import type { Firestore } from 'firebase-admin/firestore';
import { docOf } from './firestore.ts';
import type { Project, Ticket } from './types.ts';

type CommentAuthor = 'user' | 'agent' | 'system';

export async function addComment(
  db: Firestore,
  ticketId: string,
  author: CommentAuthor,
  body: string
) {
  await db
    .collection('tickets')
    .doc(ticketId)
    .collection('comments')
    .add({ author, body, createdAt: Date.now() });
}

/** Tickets by id; ids that no longer exist are left out. */
export async function ticketsById(
  db: Firestore,
  ids: readonly string[]
): Promise<Map<string, Ticket>> {
  if (ids.length === 0) return new Map();
  const snaps = await db.getAll(
    ...ids.map(id => db.collection('tickets').doc(id))
  );
  return new Map(
    snaps
      .filter(snap => snap.exists)
      .map(snap => [snap.id, docOf<Ticket>(snap)])
  );
}

/** A ticket and its project, or null when either is gone. */
export async function loadTicket(db: Firestore, ticketId: string) {
  const ticketSnap = await db.collection('tickets').doc(ticketId).get();
  if (!ticketSnap.exists) return null;
  const ticket = docOf<Ticket>(ticketSnap);
  const projectSnap = await db
    .collection('projects')
    .doc(ticket.projectId)
    .get();
  if (!projectSnap.exists) return null;
  return { ticket, project: docOf<Project>(projectSnap) };
}
