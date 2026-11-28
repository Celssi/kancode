import { adminDb } from '@/lib/server/admin';
import { route } from '@/lib/server/route';
import { startTicket } from '@/lib/server/ticketActions';

/** Queues the agent for a ticket (Start / Run again). */
export const POST = route<{ id: string }>({}, ({ params }) =>
  startTicket(adminDb(), params.id)
);
