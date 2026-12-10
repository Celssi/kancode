import type { LocalRunnerStatus, Run, RunPhase } from '@shared/types';
// Relative, so node --test can run this file without the path alias.
import { localRunnerOnline, runExecutorFor } from '../../shared/llm.ts';
import type { QueueEntry } from './queue.ts';
import { summarizeFinishedRuns, type FinishedRunStats } from './runHistory.ts';

/** The cloud (Cloud Run) node's id on the dashboard. */
export const CLOUD_NODE_ID = 'cloud';

/** The phases a run walks through, in order, for the step track. */
export const PHASE_TRACK: readonly RunPhase[] = [
  'starting',
  'cloning',
  'setup',
  'planning',
  'implementing',
  'verifying',
  'reviewing',
  'pushing',
];

export interface MachineView {
  id: string;
  kind: 'local' | 'cloud';
  /** Local: fresh heartbeat. Cloud: always available. */
  online: boolean;
  /** Why an online local machine takes no runs (Ollama, model). */
  problems: string[];
  heartbeatAt: number | null;
  /** Runs executing on this node now, oldest first. */
  running: QueueEntry[];
  /** Finished runs of the window (24 h on the dashboard). */
  stats: FinishedRunStats;
  /** Share of the window this node spent running agents, 0–1. */
  utilization: number;
}

/** Which node ran (or runs) a run. Runs from before runner ids: 'local'. Pure. */
export function machineIdOf(run: Pick<Run, 'runnerExecutor' | 'runnerId'>) {
  return runExecutorFor(run) === 'cloud_run'
    ? CLOUD_NODE_ID
    : (run.runnerId ?? 'local');
}

/**
 * One card per node: the cloud, every local machine seen in the window
 * (heartbeat or runs) and any machine running something now. Busy first,
 * then online, then by name. Pure.
 */
export function buildMachines(input: {
  runners: readonly LocalRunnerStatus[];
  running: readonly QueueEntry[];
  recent: readonly Run[];
  now: number;
  windowMs: number;
}): MachineView[] {
  const { runners, running, recent, now, windowMs } = input;
  const since = now - windowMs;
  const heartbeats = new Map(runners.map(r => [r.runnerId, r.heartbeatAt]));
  const problemsOf = new Map(runners.map(r => [r.runnerId, r.problems ?? []]));
  const ids = new Set<string>([CLOUD_NODE_ID]);
  for (const runner of runners) {
    if (runner.heartbeatAt >= since) ids.add(runner.runnerId);
  }
  for (const entry of running) ids.add(machineIdOf(entry.run));
  // Queued runs have no machine yet: they must not conjure a card.
  for (const run of recent) {
    if (run.finishedAt != null) ids.add(machineIdOf(run));
  }

  const machines = [...ids].map((id): MachineView => {
    const finished = recent.filter(
      run => run.finishedAt != null && machineIdOf(run) === id
    );
    const mine = running.filter(entry => machineIdOf(entry.run) === id);
    const busyMs = coveredMs(
      [
        ...finished.map(run => [run.startedAt, run.finishedAt ?? 0] as const),
        ...mine.map(entry => [now - entry.elapsedMs, now] as const),
      ],
      since,
      now
    );
    const heartbeatAt = heartbeats.get(id) ?? null;
    return {
      id,
      kind: id === CLOUD_NODE_ID ? 'cloud' : 'local',
      online:
        id === CLOUD_NODE_ID ||
        localRunnerOnline(heartbeatAt === null ? null : { heartbeatAt }, now),
      heartbeatAt,
      problems: problemsOf.get(id) ?? [],
      running: mine,
      stats: summarizeFinishedRuns(finished),
      utilization: Math.min(1, busyMs / windowMs),
    };
  });

  return machines.toSorted(
    (a, b) =>
      Number(b.running.length > 0) - Number(a.running.length > 0) ||
      Number(b.online) - Number(a.online) ||
      Number(a.kind === 'cloud') - Number(b.kind === 'cloud') ||
      a.id.localeCompare(b.id)
  );
}

/**
 * Time covered by the intervals inside [from, to], overlaps counted once:
 * a restarted or stale run must not double the busy time. Pure.
 */
export function coveredMs(
  intervals: readonly (readonly [number, number])[],
  from: number,
  to: number
): number {
  const clipped = intervals
    .map(([start, end]) => [Math.max(start, from), Math.min(end, to)] as const)
    .filter(([start, end]) => end > start)
    .toSorted((a, b) => a[0] - b[0]);
  let total = 0;
  let reached = from;
  for (const [start, end] of clipped) {
    if (end <= reached) continue;
    total += end - Math.max(start, reached);
    reached = end;
  }
  return total;
}

/** How far along the step track a phase is, 0-based; -1 if not on it. Pure. */
export function phaseIndex(phase: RunPhase): number {
  return PHASE_TRACK.indexOf(phase);
}
