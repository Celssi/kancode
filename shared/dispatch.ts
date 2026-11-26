import type { Firestore } from 'firebase-admin/firestore';
import { MAX_CONCURRENT_RUNS, type Run } from './types.ts';

/** A running run with no progress for this long is considered dead. */
const STALE_MS = 75 * 60 * 1000;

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
  let running = 0;
  for (const doc of active.docs) {
    const run = doc.data() as Run;
    const heartbeat = (doc.get('heartbeatAt') as number | undefined) ?? run.startedAt;
    if (now - heartbeat > STALE_MS) {
      await doc.ref.update({
        status: 'failed',
        error: 'Ajo pysähtyi ilman tilapäivitystä.',
        finishedAt: now,
      });
      await db.collection('tickets').doc(run.ticketId).update({
        status: 'failed',
        currentRunId: null,
        updatedAt: now,
      });
      continue;
    }
    running++;
  }

  const queued = await db
    .collection('runs')
    .where('status', '==', 'queued')
    .orderBy('startedAt')
    .limit(MAX_CONCURRENT_RUNS)
    .get();

  for (const doc of queued.docs) {
    if (running >= MAX_CONCURRENT_RUNS) return;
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
      const message = error instanceof Error ? error.message : String(error);
      await doc.ref.update({
        status: 'failed',
        error: `Runnerin käynnistys epäonnistui: ${message}`,
        finishedAt: Date.now(),
      });
      const ticketId = doc.get('ticketId') as string;
      await db.collection('tickets').doc(ticketId).update({
        status: 'failed',
        currentRunId: null,
        updatedAt: Date.now(),
      });
      running--;
    }
  }
}
