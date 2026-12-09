import { z } from 'zod';
import { adminDb } from '@/lib/server/admin';
import { route } from '@/lib/server/route';
import { continueTicket } from '@/lib/server/ticketActions';

const Body = z.object({
  context: z.string().trim().max(2000).optional(),
});

/** Queues the agent to continue without wiping risk or branch state. */
export const POST = route<{ id: string }, z.infer<typeof Body>>(
  { body: Body },
  ({ params, body }) =>
    continueTicket(adminDb(), params.id, { context: body.context })
);
