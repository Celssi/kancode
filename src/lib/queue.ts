import type { Run } from '@shared/types';
// Relative, so node --test can run this file without the path alias.
import { orderQueue } from '../../shared/queue.ts';
import { runStillActive } from '../../shared/types.ts';

/** A run document as stored: the runner adds a heartbeat while it works. */
export type ActiveRun = Run & { heartbeatAt?: number | null };

export interface QueueEntry {
  run: ActiveRun;
  /** Place in the queue, 1 = starts next; null for running runs. */
  position: number | null;
  /** How long it has run, or waited in the queue. */
  elapsedMs: number;
  /** A running run whose runner stopped reporting (the tick fails it). */
  stale: boolean;
}

export interface QueueView {
  running: QueueEntry[];
  queued: QueueEntry[];
}

/**
 * Queued and running runs for the queue view: running ones first (oldest
 * first), then the queue in the order dispatch starts it. Pure.
 */
export function buildQueue(runs: ActiveRun[], now: number): QueueView {
  const entry = (run: ActiveRun, position: number | null): QueueEntry => ({
    run,
    position,
    elapsedMs: Math.max(0, now - run.startedAt),
    stale: run.status === 'running' && !runStillActive(run, now),
  });
  return {
    running: runs
      .filter(run => run.status === 'running')
      .toSorted((a, b) => a.startedAt - b.startedAt)
      .map(run => entry(run, null)),
    queued: orderQueue(runs.filter(run => run.status === 'queued')).map(
      (run, i) => entry(run, i + 1)
    ),
  };
}
