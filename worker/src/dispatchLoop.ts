import { dispatchQueuedRuns } from '../../shared/dispatch.ts';
import { errorMessage } from '../../shared/errors.ts';
import { createRunnerStarter, runnerDeploymentEnv } from '../../shared/jobs.ts';
import { deploymentRunnerExecutor } from '../../shared/llm.ts';
import { APP_SETTINGS_PATH, type AppSettings } from '../../shared/types.ts';
import { localRunnerId } from '../../shared/runnerId.ts';
import { coalesce } from './coalesce.ts';
import { db } from './config.ts';
import { createOllamaWarmer, dispatchIntervalMs } from './ollamaWarmup.ts';
import { createPresenceWriter, PRESENCE_INTERVAL_MS } from './presence.ts';

/** Wait before re-subscribing a listener that failed (quota, network). */
const LISTEN_RETRY_MS = 60_000;

const startEnv = runnerDeploymentEnv(process.env);
const FALLBACK_MS = dispatchIntervalMs(startEnv);
const warm = createOllamaWarmer(startEnv);
// Only a local dispatcher announces itself: it is what the toggle routes to.
let settings: AppSettings | null = null;
const announce =
  deploymentRunnerExecutor(startEnv) === 'local'
    ? createPresenceWriter(db, startEnv, () => settings)
    : null;
let lastProblems = '';

const dispatch = coalesce(async () => {
  // Re-read .env.local each time so edits apply without a restart.
  const env = runnerDeploymentEnv(process.env);
  await dispatchQueuedRuns(db, createRunnerStarter(env), env).catch(error =>
    console.error('Dispatch failed', error)
  );
});

/** Keeps a Firestore listener alive: a failed one is re-subscribed later. */
function keepListening(
  label: string,
  subscribe: (onError: (error: Error) => void) => void
) {
  const start = () =>
    subscribe(error => {
      console.error(`${label} listener failed: ${errorMessage(error)}`);
      setTimeout(start, LISTEN_RETRY_MS);
    });
  start();
}

console.error(
  `Kancode local dispatcher (executor=${startEnv.KANCODE_RUNNER_EXECUTOR ?? 'cloud_run'}, runner ${localRunnerId(startEnv)}, fallback poll ${FALLBACK_MS}ms)`
);

// Queued runs: a new run, or one moved here by the toggle, starts at once.
// The listener costs a read per changed run instead of a poll every tick.
// Finished runs dispatch the next one themselves (lifecycle.ts).
keepListening('Queue', onError =>
  db
    .collection('runs')
    .where('status', '==', 'queued')
    .onSnapshot(() => void dispatch(), onError)
);

// The model choice lives in settings; warm the model when it changes.
// The warm-up does not block dispatching; a cold model loads meanwhile.
keepListening('Settings', onError =>
  db.doc(APP_SETTINGS_PATH).onSnapshot(snap => {
    settings = (snap.data() as AppSettings | undefined) ?? null;
    void warm(settings);
  }, onError)
);

// Fallback: stale runs and anything the listener missed.
setInterval(() => {
  void warm(settings);
  void dispatch();
}, FALLBACK_MS);

/** Heartbeat; logs readiness changes and dispatches once the machine is fixed. */
async function heartbeat(present: NonNullable<typeof announce>) {
  const problems = (await present()).join(' ');
  if (problems === lastProblems) return;
  console.error(
    problems
      ? `Kone ei ota ajoja: ${problems}`
      : 'Kone on valmis ottamaan ajoja.'
  );
  lastProblems = problems;
  if (!problems) void dispatch();
}

if (announce) {
  void heartbeat(announce);
  setInterval(() => void heartbeat(announce), PRESENCE_INTERVAL_MS);
}
