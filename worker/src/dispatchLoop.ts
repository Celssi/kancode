import { setTimeout as sleep } from 'node:timers/promises';
import { dispatchQueuedRuns } from '../../shared/dispatch.ts';
import { createRunnerStarter, runnerDeploymentEnv } from '../../shared/jobs.ts';
import { db } from './config.ts';

const INTERVAL_MS = Number(process.env.KANCODE_DISPATCH_INTERVAL_MS) || 30_000;

async function tick() {
  const env = runnerDeploymentEnv(process.env);
  await dispatchQueuedRuns(db, createRunnerStarter(env), env).catch(error =>
    console.error('Dispatch failed', error)
  );
}

console.error(
  `Kancode local dispatcher (executor=${process.env.KANCODE_RUNNER_EXECUTOR ?? 'cloud_run'}, interval ${INTERVAL_MS}ms)`
);

for (;;) {
  await tick();
  await sleep(INTERVAL_MS);
}
