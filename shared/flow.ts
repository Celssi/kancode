/**
 * Ticket workflow: comments, transitions, run enqueue, merge, and CI.
 * Implementation lives in the modules below; this file keeps the old
 * import path for callers.
 */
export { addComment, loadTicket, ticketsById } from './tickets.ts';
export { afterTransition, transitionTicket } from './transitions.ts';
export { queueUnblocked } from './dependents.ts';
export { approvedContext, enqueueRun, nextAttempts } from './enqueue.ts';
export { checkDeploy, mergeTicket } from './merge.ts';
export {
  ciActionComment,
  ciClaimRollback,
  closedPullTransition,
  decideCiAction,
  hasConflicts,
  type CiAction,
} from './ciDecision.ts';
export {
  applyClosedPull,
  checkReviewConflicts,
  evaluateTicketCi,
  reconcileClosedPull,
  ticketForBranch,
  ticketForPull,
} from './evaluateCi.ts';
