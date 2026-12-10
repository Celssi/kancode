import { z } from 'zod';
import { APP_SETTINGS_PATH, type AppSettings } from '@shared/types';
import { runTargetFor } from '@shared/llm';
import { adminDb } from '@/lib/server/admin';
import { route } from '@/lib/server/route';
import { dispatch } from '@/lib/server/runs';

const Model = z.string().trim().min(1).max(200).nullable().optional();

const Body = z.object({
  monthlyBudgetUsd: z.number().positive().max(100000).nullable().optional(),
  runnerTarget: z.enum(['cloud_run', 'local']).optional(),
  cloudModel: Model,
  localModel: Model,
});

/** Firestore batches take at most 500 writes. */
const BATCH_SIZE = 400;

/** Moves runs still waiting in the queue to the toggle's new target. */
async function retargetQueuedRuns(target: AppSettings['runnerTarget']) {
  const db = adminDb();
  const executor = runTargetFor({ runnerTarget: target });
  const queued = await db
    .collection('runs')
    .where('status', '==', 'queued')
    .get();
  // Runs whose ticket chose its own target stay where they are.
  const moving = queued.docs.filter(
    doc =>
      !doc.get('targetFromTicket') &&
      (doc.get('runnerExecutor') ?? 'cloud_run') !== executor
  );
  for (let i = 0; i < moving.length; i += BATCH_SIZE) {
    const batch = db.batch();
    for (const doc of moving.slice(i, i + BATCH_SIZE)) {
      batch.update(doc.ref, { runnerExecutor: executor });
    }
    await batch.commit();
  }
}

/**
 * Saves installation settings. Switching Lokaali / Pilvi also moves the
 * queued runs; waiting runs start when the budget or the target changes.
 */
export const POST = route<Record<string, string>, z.infer<typeof Body>>(
  { body: Body },
  async ({ body }) => {
    const patch = Object.fromEntries(
      Object.entries(body).filter(([, value]) => value !== undefined)
    );
    await adminDb().doc(APP_SETTINGS_PATH).set(patch, { merge: true });
    if (body.runnerTarget) await retargetQueuedRuns(body.runnerTarget);
    if ('monthlyBudgetUsd' in patch || body.runnerTarget) await dispatch();
    return { ok: true };
  }
);
