import { z } from 'zod';
import { adminDb } from '@/lib/server/admin';
import { route } from '@/lib/server/route';
import { moveTicket } from '@/lib/server/ticketActions';

const Body = z.object({ status: z.enum(['backlog', 'done']) });

/**
 * Moves an idle ticket to Backlog or Done by hand. Done goes through the
 * server so tickets waiting for this one start.
 */
export const POST = route<{ id: string }, z.infer<typeof Body>>(
  { body: Body },
  ({ params, body }) => moveTicket(adminDb(), params.id, body.status)
);
