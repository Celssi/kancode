import { setTimeout as sleep } from 'node:timers/promises';
import { dispatchQueuedRuns } from '../../shared/dispatch.ts';
import { createRunnerStarter, runnerDeploymentEnv } from '../../shared/jobs.ts';
import { db } from './config.ts';
import { createOllamaWarmer, dispatchIntervalMs } from './ollamaWarmup.ts';

const startEnv = runnerDeploymentEnv(process.env);
const INTERVAL_MS = dispatchIntervalMs(startEnv);
const warm = createOllamaWarmer(startEnv);

async function tick() {
  // Re-read .env.local each tick so edits apply without a restart.
  const env = runnerDeploymentEnv(process.env);
  await dispatchQueuedRuns(db, createRunnerStarter(env), env).catch(error =>
    console.error('Dispatch failed', error)
  );
}

console.error(
  `Kancode local dispatcher (executor=${startEnv.KANCODE_RUNNER_EXECUTOR ?? 'cloud_run'}, interval ${INTERVAL_MS}ms)`
);

for (;;) {
  // The warm-up does not block dispatching; a cold model loads meanwhile.
  void warm();
  await tick();
  await sleep(INTERVAL_MS);
}
