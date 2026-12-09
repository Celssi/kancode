import { runExecutorFor } from './llm.ts';
import type { Run } from './types.ts';

/** USD that counts toward budgets and stats (local Ollama runs are free). */
export function billableRunCostUsd(
  run: Pick<Run, 'costUsd' | 'runnerExecutor'>
): number {
  if (runExecutorFor(run) === 'local') return 0;
  return run.costUsd ?? 0;
}

/** Short label for UI when local runs have no real API cost. */
export function formatRunCostLabel(
  run: Pick<Run, 'costUsd' | 'runnerExecutor'>
): string | null {
  if (runExecutorFor(run) === 'local') return null;
  const cost = run.costUsd ?? 0;
  if (cost <= 0) return null;
  return `$${cost.toFixed(2)}`;
}
