import { z } from 'zod';
import { adminDb } from '@/lib/server/admin';
import { route } from '@/lib/server/route';
import { decideRisk } from '@/lib/server/ticketActions';

const Body = z.object({
  approve: z.boolean(),
  note: z.string().max(5000).optional(),
});

/** Approves or rejects a ticket's risk assessment. */
export const POST = route<{ id: string }, z.infer<typeof Body>>(
  { body: Body },
  ({ params, body }) => decideRisk(adminDb(), params.id, body)
);
