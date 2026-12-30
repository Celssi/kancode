import { testGateHoldsMerge } from './testGate.ts';
import { MAX_ATTEMPTS, type CiState, type MergePolicy, type Ticket } from './types.ts';

export type CiAction =
  | 'resolve_conflicts'
  | 'wait'
  | 'merge'
  | 'hold_for_review'
  | 'ready_for_manual_merge'
  | 'fix'
  | 'give_up';

/** Whether GitHub says the PR conflicts with its base branch. Pure. */
export function hasConflicts(pr: { mergeable?: boolean | null; mergeable_state?: string }): boolean {
  return pr.mergeable === false || pr.mergeable_state === 'dirty';
}

/**
 * What to do with a PR in review, given its CI state. A conflict comes
 * first: CI often does not even run on a PR that cannot be merged. Pure.
 */
export function decideCiAction(input: {
  state: CiState;
  reviewBlocking: boolean;
  mergePolicy: MergePolicy;
  attempts: number;
  conflict?: boolean;
  /**
   * A fix_ci run changed existing tests, agent instructions, CI or
   * check-config files, or added skips. Auto-merge is held the same way
   * as a blocking review. Implementation and address_review runs do not
   * set this.
   */
  testGateHold?: boolean;
}): CiAction {
  if (input.conflict) {
    return input.attempts >= MAX_ATTEMPTS ? 'give_up' : 'resolve_conflicts';
  }
  if (input.state === 'pending') return 'wait';
  if (input.state === 'failure') {
    return input.attempts >= MAX_ATTEMPTS ? 'give_up' : 'fix';
  }
  // Success, or a repository without CI.
  if (input.reviewBlocking || input.testGateHold) return 'hold_for_review';
  return input.mergePolicy === 'auto' ? 'merge' : 'ready_for_manual_merge';
}

const REVIEW_HOLD = 'CI on vihreä, mutta katselmoinnissa jäi korjaamattomia löydöksiä. Tarkista PR ja mergeä käsin.';

/** The ticket comment for a green PR that is not merged automatically. Pure. */
export function ciActionComment(
  action: 'hold_for_review' | 'ready_for_manual_merge',
  ticket: Pick<Ticket, 'review' | 'testGateHold'>,
): string {
  if (action === 'ready_for_manual_merge') {
    return 'CI on vihreä – valmis mergettäväksi.';
  }
  const gate = testGateHoldsMerge(ticket.testGateHold) ? (ticket.testGateHold?.reason.trim() ?? '') : '';
  if (ticket.review?.blocking && gate) return `${REVIEW_HOLD}\n\n${gate}`;
  if (gate) return gate;
  return REVIEW_HOLD;
}

/**
 * Whether a CI claim is rolled back so the next webhook or tick evaluates
 * the PR again: only while the ticket is still in review with the claimed
 * state, so a merge, a fix run or a newer result stands. Pure.
 */
export function ciClaimRollback(
  fresh: { status?: unknown; ciState?: unknown },
  claimed: 'success' | 'failure',
): boolean {
  return fresh.status === 'review' && fresh.ciState === claimed;
}

/**
 * What a PR closed on GitHub does to its ticket: merged → Done, closed
 * unmerged while in review → Backlog. A closed PR runs no more CI, so a
 * pending CI state is cleared either way. Pure.
 */
export function closedPullTransition(
  merged: boolean,
  ticket: { status?: unknown; ciState?: unknown },
  prNumber: number,
): {
  patch: Partial<Pick<Ticket, 'status' | 'ciState'>>;
  comment?: string;
} | null {
  const patch: Partial<Pick<Ticket, 'status' | 'ciState'>> = ticket.ciState === 'pending' ? { ciState: 'none' } : {};
  let comment: string | undefined;
  if (merged && ticket.status !== 'done') {
    patch.status = 'done';
    comment = `PR #${prNumber} mergetty GitHubissa.`;
  } else if (!merged && ticket.status === 'review') {
    patch.status = 'backlog';
    comment = `PR #${prNumber} suljettiin ilman mergeä.`;
  }
  if (Object.keys(patch).length === 0) return null;
  return comment ? { patch, comment } : { patch };
}
