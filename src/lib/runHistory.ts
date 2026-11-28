import type { Run } from '@shared/types';

/** Totals over a ticket's runs. Pure. */
export function runTotals(runs: Pick<Run, 'costUsd' | 'turns' | 'status'>[]) {
  return {
    count: runs.length,
    costUsd: runs.reduce((sum, run) => sum + (run.costUsd ?? 0), 0),
    turns: runs.reduce((sum, run) => sum + (run.turns ?? 0), 0),
    failed: runs.filter(run => run.status === 'failed').length,
  };
}

/** How long a finished run took; null while it is queued or running. Pure. */
export function runDurationMs(
  run: Pick<Run, 'startedAt' | 'finishedAt'>
): number | null {
  if (!run.finishedAt) return null;
  return Math.max(0, run.finishedAt - run.startedAt);
}

/** "45 s", "12 min", "1 h 5 min". Pure. */
export function formatDuration(ms: number): string {
  const s = Math.round(ms / 1000);
  if (s < 60) return `${s} s`;
  const m = Math.round(s / 60);
  if (m < 60) return `${m} min`;
  const h = Math.floor(m / 60);
  const rest = m % 60;
  return rest ? `${h} h ${rest} min` : `${h} h`;
}
