import { setTimeout as sleep } from 'node:timers/promises';
import { dispatchQueuedRuns } from '../../shared/dispatch.ts';
import { createRunnerStarter, runnerDeploymentEnv } from '../../shared/jobs.ts';
import { deploymentRunnerExecutor } from '../../shared/llm.ts';
import { APP_SETTINGS_PATH, type AppSettings } from '../../shared/types.ts';
import { db } from './config.ts';
import { createOllamaWarmer, dispatchIntervalMs } from './ollamaWarmup.ts';
import { createPresenceWriter } from './presence.ts';

const startEnv = runnerDeploymentEnv(process.env);
const INTERVAL_MS = dispatchIntervalMs(startEnv);
const warm = createOllamaWarmer(startEnv);
// Only a local dispatcher announces itself: it is what the toggle routes to.
const announce =
  deploymentRunnerExecutor(startEnv) === 'local'
    ? createPresenceWriter(db, startEnv)
    : null;

async function appSettings(): Promise<AppSettings | null> {
  try {
    const snap = await db.doc(APP_SETTINGS_PATH).get();
    return (snap.data() as AppSettings | undefined) ?? null;
  } catch {
    return null;
  }
}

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
  void appSettings().then(settings => warm(settings));
  await announce?.();
  await tick();
  await sleep(INTERVAL_MS);
}
