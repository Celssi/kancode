import { budgetAllowsRuns } from './budget.ts';
import { errorMessage } from './errors.ts';
import { transitionTicket } from './flow.ts';
import { notifyTicket } from './notify.ts';
import type { Firestore } from 'firebase-admin/firestore';
import { docOf } from './firestore.ts';
import {
  MAX_CONCURRENT_RUNS,
  runStillActive,
  type Priority,
  type Run,
} from './types.ts';

/** How many queued runs are read to pick the next ones from. */
const QUEUE_WINDOW = 50;

const PRIORITY_RANK: Record<Priority, number> = { high: 0, normal: 1, low: 2 };

/**
 * The order queued runs start in: higher priority first, then oldest first.
 * The priority is the ticket's when the run was queued; runs queued before
 * priorities were stored count as normal. Pure.
 */
export function orderQueue<T extends Pick<Run, 'priority' | 'startedAt'>>(
  runs: T[]
): T[] {
  return runs.toSorted(
    (a, b) =>
      PRIORITY_RANK[a.priority ?? 'normal'] -
        PRIORITY_RANK[b.priority ?? 'normal'] || a.startedAt - b.startedAt
  );
}

/**
 * Starts queued runs while there is room. Safe to call from anywhere
 * (API routes, webhooks, the runner when it finishes): claiming a run is a
 * transaction, so two callers never start the same run.
 */
export async function dispatchQueuedRuns(
  db: Firestore,
  startJob: (runId: string) => Promise<string | null>
): Promise<void> {
  const now = Date.now();
  const active = await db
    .collection('runs')
    .where('status', '==', 'running')
    .get();
  // Runs whose runner stopped reporting are failed; each in its own
  // transaction, so they can be closed at the same time.
  const stale = active.docs.filter(doc => {
    const run = doc.data() as Run;
    return !runStillActive(
      {
        status: run.status,
        heartbeatAt: doc.get('heartbeatAt') as number | undefined,
        startedAt: run.startedAt,
      },
      now
    );
  });
  await Promise.all(
    stale.map(doc => {
      const ticketRef = db
        .collection('tickets')
        .doc((doc.data() as Run).ticketId);
      const failedTicket = db.runTransaction(async tx => {
        const [ticketSnap, runSnap] = await Promise.all([
          tx.get(ticketRef),
          tx.get(doc.ref),
        ]);
        if (runSnap.get('status') !== 'running') return false;
        tx.update(doc.ref, {
          status: 'failed',
          error: 'Ajo pysähtyi ilman tilapäivitystä.',
          finishedAt: now,
        });
        // A newer run may already own the ticket.
        if (ticketSnap.get('currentRunId') !== doc.id) return false;
        tx.update(ticketRef, {
          status: 'failed',
          currentRunId: null,
          updatedAt: now,
        });
        return true;
      });
      return failedTicket.then(failed =>
        failed ? notifyTicket(db, ticketRef.id, 'failed') : undefined
      );
    })
  );
  let running = active.docs.length - stale.length;

  const queued = await db
    .collection('runs')
    .where('status', '==', 'queued')
    .orderBy('startedAt')
    .limit(QUEUE_WINDOW)
    .get();
  // The monthly budget holds new runs back; they stay queued until the
  // budget is raised or the month changes. Running runs finish.
  if (queued.empty || !(await budgetAllowsRuns(db, now))) return;
  const next = orderQueue(
    queued.docs.map(doc => ({ ...docOf<Run>(doc), doc }))
  ).map(item => item.doc);

  for (const doc of next) {
    if (running >= MAX_CONCURRENT_RUNS) return;
    // One claim at a time: the running count decides whether the next run
    // may start, so the claims must not overlap.
    // react-doctor-disable-next-line react-doctor/async-await-in-loop
    const claimed = await db.runTransaction(async tx => {
      const fresh = await tx.get(doc.ref);
      if (fresh.get('status') !== 'queued') return false;
      tx.update(doc.ref, {
        status: 'running',
        phase: 'starting',
        startedAt: Date.now(),
        heartbeatAt: Date.now(),
      });
      return true;
    });
    if (!claimed) continue;
    running++;
    await db
      .collection('tickets')
      .doc(doc.get('ticketId') as string)
      .update({ status: 'in_progress', updatedAt: Date.now() });
    try {
      const executionName = await startJob(doc.id);
      await doc.ref.update({ executionName });
    } catch (error) {
      await doc.ref.update({
        status: 'failed',
        error: `Runnerin käynnistys epäonnistui: ${errorMessage(error)}`,
        finishedAt: Date.now(),
      });
      await transitionTicket(db, doc.get('ticketId') as string, {
        status: 'failed',
        currentRunId: null,
      });
      running--;
    }
  }
}
