import { z } from 'zod';
import { adminDb } from '@/lib/server/admin';
import { route } from '@/lib/server/route';
import { setBlockers } from '@/lib/server/ticketActions';

const Body = z.object({ blockedBy: z.array(z.string().min(1)).max(10) });

/** Sets the tickets this one waits on. */
export const PUT = route<{ id: string }, z.infer<typeof Body>>(
  { body: Body },
  ({ params, body }) => setBlockers(adminDb(), params.id, body.blockedBy)
);
