import { z } from 'zod';
import { addComment, enqueueRun } from '@shared/flow';
import type { TicketComment } from '@shared/types';
import { adminDb } from '@/lib/server/admin';
import { route } from '@/lib/server/route';
import { dispatch } from '@/lib/server/runs';

const Body = z.object({ body: z.string().trim().min(1).max(20000) });

/** Posts the user's reply and, if the agent was waiting for it, resumes. */
export const POST = route<{ id: string }, z.infer<typeof Body>>(
  { body: Body },
  async ({ params, body }) => {
    const db = adminDb();
    const ticketRef = db.collection('tickets').doc(params.id);
    await addComment(db, params.id, 'user', body.body);
    const ticket = await ticketRef.get();
    if (ticket.get('status') !== 'needs_input') return { resumed: false };

    const comments = await ticketRef
      .collection('comments')
      .orderBy('createdAt')
      .get();
    const thread = comments.docs
      .map(doc => doc.data() as TicketComment)
      .map(c => `${c.author}: ${c.body}`)
      .join('\n\n');
    const runId = await enqueueRun(db, params.id, 'resume', {
      context: thread,
    });
    await dispatch();
    return { resumed: Boolean(runId) };
  }
);
