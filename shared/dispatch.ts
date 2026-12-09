import { budgetAllowsRuns } from './budget.ts';
import { errorMessage } from './errors.ts';
import { transitionTicket } from './flow.ts';
import { dispatchClaimsRun, maxConcurrentRuns, type Env } from './llm.ts';
import { notifyTicket } from './notify.ts';
import { orderQueue } from './queue.ts';
import type { Firestore } from 'firebase-admin/firestore';
import { docOf } from './firestore.ts';
import type { StartRunnerJob } from './jobs.ts';
import { newRunnerSecret } from './runnerAuth.ts';
import { runStillActive, type Run } from './types.ts';

/** How many queued runs are read to pick the next ones from. */
const QUEUE_WINDOW = 50;

/**
 * Starts queued runs while there is room. Safe to call from anywhere
 * (API routes, webhooks, the runner when it finishes): claiming a run is a
 * transaction, so two callers never start the same run.
 */
export async function dispatchQueuedRuns(
  db: Firestore,
  startJob: StartRunnerJob,
  env: Env = process.env
): Promise<void> {
  const limit = maxConcurrentRuns(env);
  const now = Date.now();
  const active = await db
    .collection('runs')
    .where('status', '==', 'running')
    .get();
  const activeMine = active.docs.filter(doc =>
    dispatchClaimsRun(docOf<Run>(doc), env)
  );
  // Runs whose runner stopped reporting are failed; each in its own
  // transaction, so they can be closed at the same time.
  const stale = activeMine.filter(doc => {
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
  let running = activeMine.length - stale.length;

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
    queued.docs
      .map(doc => ({ ...docOf<Run>(doc), doc }))
      .filter(item => dispatchClaimsRun(item, env))
  ).map(item => item.doc);

  for (const doc of next) {
    if (running >= limit) return;
    // One claim at a time: the running count decides whether the next run
    // may start, so the claims must not overlap.
    // Each execution gets its own secret for GitHub tokens (runnerAuth.ts).
    const { secret, hash } = newRunnerSecret();
    // react-doctor-disable-next-line react-doctor/async-await-in-loop
    const claimed = await db.runTransaction(async tx => {
      const fresh = await tx.get(doc.ref);
      if (fresh.get('status') !== 'queued') return false;
      tx.update(doc.ref, {
        status: 'running',
        phase: 'starting',
        startedAt: Date.now(),
        heartbeatAt: Date.now(),
        runnerSecretHash: hash,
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
      const executionName = await startJob(doc.id, secret);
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
