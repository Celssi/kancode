import { dispatchQueuedRuns } from '@shared/dispatch';
import { createRunnerStarter, runnerDeploymentEnv } from '@shared/jobs';
import { adminDb } from '@/lib/server/admin';
import { warnIfLocalRunnerInProduction } from '@/lib/server/deployment';

/** Starts queued runs; errors are logged, never thrown to the caller. */
export async function dispatch() {
  warnIfLocalRunnerInProduction();
  try {
    const env = runnerDeploymentEnv(process.env);
    await dispatchQueuedRuns(adminDb(), createRunnerStarter(env), env);
  } catch (error) {
    console.error('Dispatch failed', error);
  }
}
