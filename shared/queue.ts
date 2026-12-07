import type { Priority, Run } from './types.ts';

/** Lower starts first. */
export const PRIORITY_RANK: Record<Priority, number> = {
  high: 0,
  normal: 1,
  low: 2,
};

/**
 * The order queued runs start in: higher priority first, then oldest first.
 * The priority is the ticket's when the run was queued; runs queued before
 * priorities were stored count as normal. Pure.
 */
export function orderQueue<T extends Pick<Run, 'priority' | 'startedAt'>>(
  runs: T[]
): T[] {
  return runs.toSorted(
    (a, b) =>
      PRIORITY_RANK[a.priority ?? 'normal'] -
        PRIORITY_RANK[b.priority ?? 'normal'] || a.startedAt - b.startedAt
  );
}
