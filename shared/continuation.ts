import type { RunKind, Ticket } from './types.ts';

/** Options for enqueueing after failure or Ollama re-queue (keep branch + risk). */
export type ContinuationEnqueue = {
  kind: RunKind;
  restart: false;
  countsAttempt: false;
  riskApproved?: true;
  context?: string;
};

/**
 * Next implement/resume run without wiping risk, WIP on branch, or auto-retry count.
 * `riskApproved` only when the owner already approved a high-risk assessment.
 */
export function continuationEnqueueOptions(
  ticket: Ticket,
  context?: string,
  options?: { priorRunRiskApproved?: boolean }
): ContinuationEnqueue {
  const riskApproved =
    ticket.risk?.decision === 'approved' ||
    Boolean(options?.priorRunRiskApproved);
  return {
    kind: 'implement',
    restart: false,
    countsAttempt: false,
    ...(riskApproved ? { riskApproved: true } : {}),
    ...(context?.trim() ? { context: context.trim() } : {}),
  };
}
