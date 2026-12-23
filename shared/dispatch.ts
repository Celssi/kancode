import { budgetAllowsRuns } from './budget.ts';
import { errorMessage } from './errors.ts';
import { transitionTicket } from './flow.ts';
import {
  deploymentRunnerExecutor,
  dispatchClaimsRun,
  localRunnerOnline,
  maxConcurrentRuns,
  type Env,
} from './llm.ts';
import { notifyTicket } from './notify.ts';
import { orderQueue } from './queue.ts';
import type {
  DocumentSnapshot,
  Firestore,
  Transaction,
} from 'firebase-admin/firestore';
import { docOf } from './firestore.ts';
import type { StartRunnerJob } from './jobs.ts';
import { newRunnerSecret } from './runnerAuth.ts';
import { localRunnerId } from './runnerId.ts';
import { pinDecision, pinOwnerId } from './runnerPin.ts';
import { occupiedSlots, type RunSlot } from './runSlots.ts';
import { runsToFail } from './staleRuns.ts';
import {
  RUNNERS_COLLECTION,
  runStillActive,
  type LocalRunnerStatus,
  type Run,
} from './types.ts';

/** The slot-deciding fields of a run document (heartbeatAt is not on Run). */
function slotOf(doc: DocumentSnapshot): RunSlot {
  return {
    status: doc.get('status') as string | undefined,
    runnerExecutor: doc.get('runnerExecutor') as RunSlot['runnerExecutor'],
    runnerId: doc.get('runnerId') as string | null | undefined,
    heartbeatAt: doc.get('heartbeatAt') as number | null | undefined,
    startedAt: doc.get('startedAt') as number | null | undefined,
  };
}

/** How many queued runs are read to pick the next ones from. */
const QUEUE_WINDOW = 50;

/**
 * Starts queued runs while there is room. Safe to call from anywhere
 * (API routes, webhooks, the runner when it finishes): claiming a run is a
 * transaction, so two callers never start the same run.
 *
 * Locally several machines share the queue. Each counts only its own running
 * runs against the limit and stamps `runnerId` on what it claims. Parts of a
 * split chain follow the machine pinned on the parent (`runnerPin.ts`).
 */
export async function dispatchQueuedRuns(
  db: Firestore,
  startJob: StartRunnerJob,
  env: Env = process.env
): Promise<void> {
  const limit = maxConcurrentRuns(env);
  const now = Date.now();
  const me =
    deploymentRunnerExecutor(env) === 'local' ? localRunnerId(env) : null;
  const active = await db
    .collection('runs')
    .where('status', '==', 'running')
    .get();
  const activeMine = active.docs.filter(doc =>
    dispatchClaimsRun(docOf<Run>(doc), env)
  );
  // Runs whose runner stopped reporting are failed; each in its own
  // transaction, so they can be closed at the same time. The cloud tick
  // closes every stale run, including local ones no machine reports back.
  const stale = runsToFail(
    active.docs.map(doc => ({ doc, ...slotOf(doc) })),
    env,
    now,
    me
  ).map(run => run.doc);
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
        // A heartbeat may have arrived since the read above.
        if (runStillActive(slotOf(runSnap), Date.now())) return false;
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
  // The limit is per machine; runs from before runner ids count as ours.
  let running = occupiedSlots(activeMine.map(slotOf), env, me, now);

  // A machine that reports problems (no Ollama, no model) takes nothing.
  if (me !== null) {
    const self = await db.collection(RUNNERS_COLLECTION).doc(me).get();
    if ((self.get('problems') as string[] | undefined)?.length) return;
  }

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
      if (fresh.get('status') !== 'queued') return 'skip';
      // The count is read in the transaction: parallel dispatchers (webhook,
      // tick, a finishing run, a user start) cannot go past the limit.
      if (me === null) {
        const runningNow = await tx.get(
          db.collection('runs').where('status', '==', 'running')
        );
        const slots = runningNow.docs.map(slotOf);
        if (occupiedSlots(slots, env, null, Date.now()) >= limit) return 'full';
      }
      const ticketRef = db
        .collection('tickets')
        .doc(fresh.get('ticketId') as string);
      const ticketSnap = await tx.get(ticketRef);
      if (me !== null) {
        const local = await claimLocally(db, tx, ticketSnap, me, limit);
        if (local !== 'claim') return local;
      }
      tx.update(doc.ref, {
        status: 'running',
        phase: 'starting',
        startedAt: Date.now(),
        heartbeatAt: Date.now(),
        ...(me !== null ? { runnerId: me } : {}),
      });
      tx.set(doc.ref.collection('private').doc('auth'), { hash });
      if (ticketSnap.exists) {
        tx.update(ticketRef, { status: 'in_progress', updatedAt: Date.now() });
      }
      return 'claim';
    });
    if (claimed === 'full') return;
    if (claimed !== 'claim') continue;
    running++;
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

/**
 * The local part of a claim, inside the claim transaction. 'full' when this
 * machine already runs its limit: the count is read in the transaction, so
 * the dispatcher, the web server and a finishing run on one machine cannot
 * start two runs side by side. 'skip' when the run's chain is pinned to
 * another machine that is online. Else stamps this machine on the ticket
 * (and pins the chain's parent). The ticket is read by the caller in the
 * same transaction. Reads before writes.
 */
async function claimLocally(
  db: Firestore,
  tx: Transaction,
  ticketSnap: DocumentSnapshot,
  me: string,
  limit: number
): Promise<'claim' | 'skip' | 'full'> {
  const mine = await tx.get(
    db
      .collection('runs')
      .where('status', '==', 'running')
      .where('runnerId', '==', me)
  );
  if (mine.size >= limit) return 'full';
  const ticketRef = ticketSnap.ref;
  const ownerId = ticketSnap.exists
    ? pinOwnerId({
        splitFromTicketId: ticketSnap.get('splitFromTicketId') as
          string | undefined,
      })
    : null;
  const ownerRef = ownerId ? db.collection('tickets').doc(ownerId) : null;
  const ownerSnap = ownerRef ? await tx.get(ownerRef) : null;
  const pinned = ownerSnap?.exists
    ? ((ownerSnap.get('localRunnerId') as string | null | undefined) ?? null)
    : null;
  let pinnedOnline = false;
  if (pinned && pinned !== me) {
    const status = await tx.get(db.collection(RUNNERS_COLLECTION).doc(pinned));
    pinnedOnline = localRunnerOnline(
      status.data() as LocalRunnerStatus | undefined,
      Date.now()
    );
  }
  const decision = ownerRef
    ? pinDecision({ pinned, me, pinnedOnline })
    : 'claim';
  if (decision === 'skip') return 'skip';
  if (ticketSnap.exists) tx.update(ticketRef, { localRunnerId: me });
  if (decision === 'claim_and_pin' && ownerRef && ownerSnap?.exists) {
    tx.update(ownerRef, { localRunnerId: me });
  }
  return 'claim';
}
