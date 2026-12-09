import { dispatchQueuedRuns } from '@shared/dispatch';
import { createRunnerStarter } from '@shared/jobs';
import { adminDb } from '@/lib/server/admin';
import { warnIfLocalRunnerInProduction } from '@/lib/server/deployment';

const startRunnerJob = createRunnerStarter(process.env);

/** Starts queued runs; errors are logged, never thrown to the caller. */
export async function dispatch() {
  warnIfLocalRunnerInProduction();
  try {
    await dispatchQueuedRuns(adminDb(), startRunnerJob);
  } catch (error) {
    console.error('Dispatch failed', error);
  }
}
