import { dispatchClaimsRun, type Env, type RunnerExecutor } from './llm.ts';
import { runStillActive } from './types.ts';

/** The fields of a run that decide whether it takes a concurrency slot. */
export interface RunSlot {
  status?: string;
  runnerExecutor?: RunnerExecutor;
  runnerId?: string | null;
  heartbeatAt?: number | null;
  startedAt?: number | null;
}

/**
 * How many of `runs` take a slot of this dispatcher's limit: running runs of
 * its executor whose heartbeat is not stale. Locally only this machine's
 * runs count (`me`); runs from before runner ids count as ours. Pure.
 */
export function occupiedSlots(
  runs: readonly RunSlot[],
  env: Env,
  me: string | null,
  now: number
): number {
  return runs.filter(
    run =>
      run.status === 'running' &&
      dispatchClaimsRun(run, env) &&
      runStillActive(run, now) &&
      (me === null || (run.runnerId ?? me) === me)
  ).length;
}
