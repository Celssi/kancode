import type { Run } from '@shared/types';
import { billableRunCostUsd } from '../../shared/runCost.ts';

type RunUsage = Pick<
  Run,
  | 'costUsd'
  | 'turns'
  | 'status'
  | 'startedAt'
  | 'finishedAt'
  | 'inputTokens'
  | 'outputTokens'
>;

/** Totals over a ticket's runs. Pure. */
export function runTotals(
  runs: Pick<Run, 'costUsd' | 'turns' | 'status' | 'runnerExecutor'>[]
) {
  return {
    count: runs.length,
    costUsd: runs.reduce((sum, run) => sum + billableRunCostUsd(run), 0),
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

/** Elapsed time since the run started (live or finished). Pure. */
export function runElapsedMs(
  run: Pick<Run, 'startedAt' | 'finishedAt'>,
  now = Date.now()
): number {
  const end = run.finishedAt ?? now;
  return Math.max(0, end - run.startedAt);
}

/** Throughput for a finished or in-progress run. Pure. */
export function outputTokensPerSecond(
  outputTokens: number | undefined,
  durationMs: number
): number | null {
  if (!outputTokens || outputTokens <= 0 || durationMs <= 0) return null;
  return outputTokens / (durationMs / 1000);
}

/** Turns per minute while the run is active. Pure. */
export function turnsPerMinute(
  turns: number | undefined,
  durationMs: number
): number | null {
  if (!turns || turns <= 0 || durationMs <= 0) return null;
  return turns / (durationMs / 60_000);
}

/** "12k" / "1,2M" style token counts. Pure. */
export function formatTokenCount(n: number): string {
  if (n < 1000) return String(n);
  if (n < 1_000_000) {
    const k = n / 1000;
    return `${k < 10 ? k.toFixed(1).replace('.', ',') : Math.round(k)}k`;
  }
  return `${(n / 1_000_000).toFixed(1).replace('.', ',')}M`;
}

/** Human-readable generation speed. Pure. */
export function formatTokPerSec(rate: number): string {
  if (rate < 1) return `${rate.toFixed(2)} tok/s`;
  if (rate < 100) return `${rate.toFixed(1)} tok/s`;
  return `${Math.round(rate)} tok/s`;
}

export interface ActiveRunStats {
  count: number;
  turns: number;
  outputTokens: number;
  costUsd: number;
  outputTokPerSec: number | null;
}

/** Totals and throughput for runs that are executing right now. Pure. */
export function summarizeActiveRuns(
  entries: {
    run: Pick<Run, 'turns' | 'outputTokens' | 'costUsd'>;
    elapsedMs: number;
  }[]
): ActiveRunStats {
  let turns = 0;
  let outputTokens = 0;
  let costUsd = 0;
  let outputMs = 0;
  for (const { run, elapsedMs } of entries) {
    turns += run.turns ?? 0;
    outputTokens += run.outputTokens ?? 0;
    costUsd += run.costUsd ?? 0;
    if ((run.outputTokens ?? 0) > 0 && elapsedMs > 0) {
      outputMs += elapsedMs;
    }
  }
  return {
    count: entries.length,
    turns,
    outputTokens,
    costUsd,
    outputTokPerSec:
      outputTokens > 0 && outputMs > 0
        ? outputTokens / (outputMs / 1000)
        : null,
  };
}

export interface FinishedRunStats {
  count: number;
  costUsd: number;
  turns: number;
  outputTokens: number;
  successRate: number | null;
  medianDurationMs: number | null;
  medianOutputTokPerSec: number | null;
}

function median(values: number[]): number | null {
  if (values.length === 0) return null;
  const sorted = values.toSorted((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  const upper = sorted[mid] ?? 0;
  return sorted.length % 2 ? upper : ((sorted[mid - 1] ?? upper) + upper) / 2;
}

/** Aggregates finished runs (e.g. the last 24 h from the caller). Pure. */
export function summarizeFinishedRuns(runs: RunUsage[]): FinishedRunStats {
  let costUsd = 0;
  let turns = 0;
  let outputTokens = 0;
  let succeeded = 0;
  const durations: number[] = [];
  const rates: number[] = [];

  for (const run of runs) {
    if (run.finishedAt == null) continue;
    costUsd += run.costUsd ?? 0;
    turns += run.turns ?? 0;
    outputTokens += run.outputTokens ?? 0;
    const duration = Math.max(0, run.finishedAt - run.startedAt);
    durations.push(duration);
    if (
      run.status === 'succeeded' ||
      run.status === 'needs_input' ||
      run.status === 'needs_approval'
    ) {
      succeeded += 1;
    }
    const rate = outputTokensPerSecond(run.outputTokens, duration);
    if (rate !== null) rates.push(rate);
  }

  const count = durations.length;
  return {
    count,
    costUsd,
    turns,
    outputTokens,
    successRate: count ? succeeded / count : null,
    medianDurationMs: median(durations),
    medianOutputTokPerSec: median(rates),
  };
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
