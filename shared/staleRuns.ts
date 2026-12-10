import {
  deploymentRunnerExecutor,
  dispatchClaimsRun,
  type Env,
} from './llm.ts';
import { runStillActive } from './types.ts';
import type { RunSlot } from './runSlots.ts';

/**
 * The running runs whose heartbeat has gone stale and should be failed.
 *
 * Cloud (`me === null`): every stale running run, local runs (and legacy
 * runs without a runnerExecutor) included — no machine reports them back to
 * the cloud tick. Local (`me` set): only this machine's own runs
 * (`runnerId`, unstamped runs count as ours), so a machine never fails
 * another machine's run or a cloud run.
 *
 * A run counts only while its status is running. Pure.
 */
export function runsToFail<T extends RunSlot>(
  runs: readonly T[],
  env: Env,
  now: number,
  me: string | null
): T[] {
  return runs.filter(
    run =>
      run.status === 'running' &&
      (deploymentRunnerExecutor(env) !== 'local' ||
        dispatchClaimsRun(run, env)) &&
      (me === null || (run.runnerId ?? me) === me) &&
      !runStillActive(run, now)
  );
}
