import type { Run, RunKind } from '@shared/types';
// Relative, so node --test can run this file without the path alias.
import { billableRunCostUsd } from '../../shared/runCost.ts';
import { startOfDay, startOfMonth } from '../../shared/time.ts';

const DAY_MS = 24 * 60 * 60 * 1000;
export const STATS_WINDOW_MS = 30 * DAY_MS;

export interface CostLine {
  id: string;
  costUsd: number;
  runs: number;
}

export interface RunStats {
  spentTodayUsd: number;
  spentMonthUsd: number;
  spent30dUsd: number;
  /** Projects by spend in the last 30 days, most expensive first. */
  byProject: CostLine[];
  /** The five most expensive tickets in the last 30 days. */
  topTickets: (CostLine & { projectId: string })[];
  /** Finished runs in the last 30 days. */
  finished: number;
  /** Share of finished runs that succeeded or asked a question; null = none. */
  successRate: number | null;
  medianDurationMs: number | null;
  byKind: Partial<Record<RunKind, number>>;
}

/** The oldest run the statistics need: 30 days back or the month start. */
export function statsSince(now: number): number {
  return Math.min(now - STATS_WINDOW_MS, startOfMonth(now));
}

function addTo(map: Map<string, CostLine>, id: string, cost: number) {
  const line = map.get(id) ?? { id, costUsd: 0, runs: 0 };
  line.costUsd += cost;
  line.runs += 1;
  map.set(id, line);
}

function median(values: number[]): number | null {
  if (values.length === 0) return null;
  const sorted = values.toSorted((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  const upper = sorted[mid] ?? 0;
  return sorted.length % 2 ? upper : ((sorted[mid - 1] ?? upper) + upper) / 2;
}

const byCost = (a: CostLine, b: CostLine) => b.costUsd - a.costUsd;

/** Spending and outcomes of recent runs. Pure. */
export function summarizeRuns(runs: Run[], now: number): RunStats {
  const today = startOfDay(now);
  const month = startOfMonth(now);
  const windowStart = now - STATS_WINDOW_MS;
  const projects = new Map<string, CostLine>();
  const tickets = new Map<string, CostLine>();
  const ticketProject = new Map<string, string>();
  const durations: number[] = [];
  const byKind: Partial<Record<RunKind, number>> = {};
  let spentTodayUsd = 0;
  let spentMonthUsd = 0;
  let spent30dUsd = 0;
  let finished = 0;
  let succeeded = 0;

  for (const run of runs) {
    const cost = billableRunCostUsd(run);
    if (run.startedAt >= today) spentTodayUsd += cost;
    if (run.startedAt >= month) spentMonthUsd += cost;
    if (run.startedAt < windowStart) continue;
    spent30dUsd += cost;
    addTo(projects, run.projectId, cost);
    addTo(tickets, run.ticketId, cost);
    ticketProject.set(run.ticketId, run.projectId);
    byKind[run.kind] = (byKind[run.kind] ?? 0) + 1;
    if (run.finishedAt === null) continue;
    finished += 1;
    // Stopping to ask the owner is the run doing its job.
    if (
      run.status === 'succeeded' ||
      run.status === 'needs_input' ||
      run.status === 'needs_approval'
    ) {
      succeeded += 1;
    }
    durations.push(run.finishedAt - run.startedAt);
  }

  return {
    spentTodayUsd,
    spentMonthUsd,
    spent30dUsd,
    byProject: [...projects.values()].toSorted(byCost),
    topTickets: [...tickets.values()]
      .toSorted(byCost)
      .slice(0, 5)
      .map(line => ({ ...line, projectId: ticketProject.get(line.id) ?? '' })),
    finished,
    successRate: finished ? succeeded / finished : null,
    medianDurationMs: median(durations),
    byKind,
  };
}

/** "1.23 $" */
export function formatUsd(value: number): string {
  return `${value.toFixed(2)} $`;
}

/** "12 min" / "1 h 5 min" */
export function formatStatsDuration(ms: number): string {
  const minutes = Math.round(ms / 60000);
  if (minutes < 60) return `${minutes} min`;
  const rest = minutes % 60;
  return `${Math.floor(minutes / 60)} h${rest ? ` ${rest} min` : ''}`;
}
