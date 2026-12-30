import type { Ticket } from './types.ts';

/** How often Cloud Scheduler calls the tick. */
export const TICK_INTERVAL_MIN = 10;
/** A PR whose CI has been pending this long is asked about again. */
export const CI_RECHECK_MS = 30 * 60 * 1000;

/**
 * Whether a ticket in review has waited for CI long enough that a missed
 * webhook is likely, so the tick reads the PR's state itself. Pure.
 */
export function ciRecheckDue(
  ticket: Pick<Ticket, 'status' | 'ciState' | 'prNumber' | 'updatedAt'>,
  now: number,
): boolean {
  return (
    ticket.status === 'review' &&
    ticket.ciState === 'pending' &&
    Boolean(ticket.prNumber) &&
    now - ticket.updatedAt >= CI_RECHECK_MS
  );
}

/**
 * Whether a ticket in review has been idle long enough that its PR is read
 * from GitHub in case it was merged or closed and the webhook was lost
 * (GitHub does not redeliver failed webhooks). Pending CI is left to
 * `ciRecheckDue`, whose evaluation handles a closed PR too. Pure.
 */
export function closedPullRecheckDue(
  ticket: Pick<Ticket, 'status' | 'ciState' | 'prNumber' | 'updatedAt'>,
  now: number,
): boolean {
  return (
    ticket.status === 'review' &&
    ticket.ciState !== 'pending' &&
    Boolean(ticket.prNumber) &&
    now - ticket.updatedAt >= CI_RECHECK_MS
  );
}

/**
 * Whether a bearer identity may call the tick: a Google-signed OIDC token
 * for this endpoint from the scheduler's service account. Pure.
 */
export function tickCallerAllowed(
  claims: { email?: string; email_verified?: boolean; aud?: string } | null,
  expected: { email: string; audience: string },
): boolean {
  return (
    claims !== null &&
    claims.email_verified === true &&
    claims.email === expected.email &&
    claims.aud === expected.audience
  );
}
