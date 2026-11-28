import { adminDb } from '@/lib/server/admin';
import { route } from '@/lib/server/route';
import { cancelTicket } from '@/lib/server/ticketActions';

/** Stops the ticket's active run and returns the ticket to the backlog. */
export const POST = route<{ id: string }>({}, ({ params }) =>
  cancelTicket(adminDb(), params.id)
);
