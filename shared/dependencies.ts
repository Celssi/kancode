import type { Ticket } from './types.ts';

/** Max tickets one ticket can wait on. */
export const MAX_BLOCKERS = 10;

type Node = Pick<Ticket, 'id' | 'status' | 'blockedBy'>;

/**
 * The blockers that are not done yet. A blocker that no longer exists does
 * not hold the ticket back. Pure.
 */
export function pendingBlockers<T extends Node>(
  ticket: Pick<Ticket, 'blockedBy'>,
  byId: ReadonlyMap<string, T>
): T[] {
  return (ticket.blockedBy ?? [])
    .map(id => byId.get(id))
    .filter((blocker): blocker is T => !!blocker && blocker.status !== 'done');
}

/**
 * Whether making `ticketId` wait on `blockers` would close a loop: some
 * blocker already waits, directly or through others, on the ticket. Pure.
 */
export function createsCycle(
  ticketId: string,
  blockers: readonly string[],
  byId: ReadonlyMap<string, Node>
): boolean {
  const seen = new Set<string>();
  const stack = [...blockers];
  while (stack.length > 0) {
    const id = stack.pop();
    if (id === undefined || seen.has(id)) continue;
    if (id === ticketId) return true;
    seen.add(id);
    stack.push(...(byId.get(id)?.blockedBy ?? []));
  }
  return false;
}

/**
 * A ticket that waits in Todo for its blockers: put there by Start while a
 * blocker was unfinished, with no run of its own yet. Pure.
 */
export function isWaiting(
  ticket: Pick<Ticket, 'status' | 'currentRunId' | 'blockedBy'>
): boolean {
  return (
    ticket.status === 'todo' &&
    !ticket.currentRunId &&
    (ticket.blockedBy?.length ?? 0) > 0
  );
}
