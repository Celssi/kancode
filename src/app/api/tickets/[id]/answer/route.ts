import { z } from 'zod';
import { adminDb } from '@/lib/server/admin';
import { route } from '@/lib/server/route';
import { answerTicket } from '@/lib/server/ticketActions';

const Body = z.object({ body: z.string().trim().min(1).max(20000) });

/** Posts the user's reply and, if the agent was waiting for it, resumes. */
export const POST = route<{ id: string }, z.infer<typeof Body>>(
  { body: Body },
  ({ params, body }) => answerTicket(adminDb(), params.id, body.body)
);
