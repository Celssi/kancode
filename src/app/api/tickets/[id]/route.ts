import { adminDb } from '@/lib/server/admin';
import { deleteTicketCompletely } from '@/lib/server/cleanup';
import { dispatch } from '@/lib/server/runs';
import { route } from '@/lib/server/route';

/**
 * Deletes a ticket with its runs, comments and attachments; an unmerged PR
 * is closed and its branch deleted.
 */
export const DELETE = route<{ id: string }>({}, async ({ params }) => {
  await deleteTicketCompletely(adminDb(), params.id);
  // A stopped run frees a slot for the queue.
  await dispatch();
  return { ok: true };
});
