import type { Ticket } from './types.ts';

/**
 * The ticket whose machine a run follows: a split part follows its parent,
 * so every part of a chain runs on one machine (shared branch, warm
 * checkout). Null for an ordinary ticket, which any machine may take. Pure.
 */
export function pinOwnerId(
  ticket: Pick<Ticket, 'splitFromTicketId'>
): string | null {
  return ticket.splitFromTicketId ?? null;
}

export type PinDecision = 'claim' | 'claim_and_pin' | 'skip';

/**
 * Whether this machine may claim a run of a pinned chain. A chain without a
 * machine is pinned to the claimer; a chain whose machine has gone offline
 * is taken over, so a closed laptop does not strand it. Pure.
 */
export function pinDecision(input: {
  pinned: string | null | undefined;
  me: string;
  pinnedOnline: boolean;
}): PinDecision {
  const { pinned, me, pinnedOnline } = input;
  if (!pinned) return 'claim_and_pin';
  if (pinned === me) return 'claim';
  return pinnedOnline ? 'skip' : 'claim_and_pin';
}
