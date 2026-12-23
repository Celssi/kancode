import type { Firestore } from 'firebase-admin/firestore';
import { queueUnblocked } from './dependents.ts';
import { notifyTicket } from './notify.ts';
import { addComment } from './tickets.ts';
import type { Ticket } from './types.ts';

/**
 * Updates a ticket (stamping `updatedAt`), optionally explains the change
 * with a system comment, and notifies the user's devices when the new
 * status is one they want to hear about.
 */
export async function transitionTicket(
  db: Firestore,
  ticketId: string,
  patch: Partial<Omit<Ticket, 'id'>>,
  comment?: string
) {
  await db
    .collection('tickets')
    .doc(ticketId)
    .update({ ...patch, updatedAt: Date.now() });
  await afterTransition(db, ticketId, patch, comment);
}

/**
 * What follows a ticket update: the comment, the notification and, when it
 * is done, its waiting dependents. For callers that update the ticket in
 * their own transaction.
 */
export async function afterTransition(
  db: Firestore,
  ticketId: string,
  patch: Partial<Omit<Ticket, 'id'>>,
  comment?: string
) {
  if (comment) await addComment(db, ticketId, 'system', comment);
  if (patch.status) await notifyTicket(db, ticketId, patch.status);
  if (patch.status === 'done') {
    await queueUnblocked(db, ticketId).catch(error =>
      console.error('Starting dependent tickets failed', error)
    );
  }
}
