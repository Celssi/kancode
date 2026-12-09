import type { Ticket } from './types.ts';

export type MatchCandidate = Pick<
  Ticket,
  'id' | 'status' | 'prNumber' | 'splitIntoTicketIds'
>;

/** A split parent only mirrors its current part's PR; it is never the owner. */
function isSplitParent(ticket: MatchCandidate): boolean {
  return (ticket.splitIntoTicketIds?.length ?? 0) > 0;
}

/**
 * The ticket a GitHub event about a PR or a branch belongs to. The parts of
 * a split ticket share one branch, and the parent copies the current part's
 * PR number, so a plain "first match" can pick the wrong ticket. Pure.
 *
 * - With `prNumber`: the non-parent ticket that owns that PR.
 * - With a branch only: the non-parent, not-done ticket with a PR on it
 *   (in review first), or the only ticket on the branch. Null when
 *   ambiguous.
 */
export function pickEventTicket(
  candidates: readonly MatchCandidate[],
  prNumber?: number
): string | null {
  const owners = candidates.filter(ticket => !isSplitParent(ticket));
  if (prNumber !== undefined) {
    return owners.find(ticket => ticket.prNumber === prNumber)?.id ?? null;
  }
  // A done part's PR is merged; branch events are about the open one.
  const withPull = owners.filter(
    ticket => ticket.prNumber != null && ticket.status !== 'done'
  );
  const inReview = withPull.filter(ticket => ticket.status === 'review');
  if (inReview.length === 1) return inReview[0]?.id ?? null;
  if (inReview.length === 0 && withPull.length === 1) {
    return withPull[0]?.id ?? null;
  }
  if (withPull.length === 0 && candidates.length === 1) {
    // A lone ticket keeps the old behaviour, done or not.
    return candidates[0]?.id ?? null;
  }
  return null;
}
