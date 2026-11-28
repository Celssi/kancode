import type { Ticket } from './types.ts';

/** What deleting a ticket does on GitHub. */
export interface PullCleanup {
  /** The open PR to close; null when there is none or it was merged. */
  closePull: number | null;
  /** The branch to delete; null when there is none or the work was merged. */
  deleteBranch: string | null;
}

/**
 * GitHub cleanup for a deleted ticket: unmerged work (an open PR and its
 * branch) is closed and removed. A done ticket's PR is merged history and
 * stays. Pure.
 */
export function pullCleanup(
  ticket: Pick<Ticket, 'status' | 'prNumber' | 'branch'>
): PullCleanup {
  if (ticket.status === 'done') return { closePull: null, deleteBranch: null };
  return {
    closePull: ticket.prNumber ?? null,
    deleteBranch: ticket.branch?.startsWith('kancode/') ? ticket.branch : null,
  };
}

/** The storage prefix holding a ticket's attachments. Pure. */
export function attachmentPrefix(ticketId: string): string {
  return `tickets/${ticketId}/`;
}
