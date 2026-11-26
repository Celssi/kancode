import { dispatchQueuedRuns } from '@shared/dispatch';
import { adminDb } from '@/lib/server/admin';
import { startRunnerJob } from '@/lib/server/jobs';

/** Starts queued runs; errors are logged, never thrown to the caller. */
export async function dispatch() {
  try {
    await dispatchQueuedRuns(adminDb(), startRunnerJob);
  } catch (error) {
    console.error('Dispatch failed', error);
  }
}
