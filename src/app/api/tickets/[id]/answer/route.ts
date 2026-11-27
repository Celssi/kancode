import { addComment, enqueueRun } from '@shared/flow';
import type { TicketComment } from '@shared/types';
import { adminDb } from '@/lib/server/admin';
import { allowedUser, unauthorized } from '@/lib/server/auth';
import { dispatch } from '@/lib/server/runs';

/** Posts the user's reply and, if the agent was waiting for it, resumes. */
export async function POST(
  request: Request,
  ctx: { params: Promise<{ id: string }> }
) {
  if (!(await allowedUser(request))) return unauthorized();
  const { id } = await ctx.params;
  const body = (await request.json().catch(() => null)) as {
    body?: string;
  } | null;
  const text = body?.body?.trim();
  if (!text) return Response.json({ error: 'Tyhjä viesti.' }, { status: 400 });

  const db = adminDb();
  await addComment(db, id, 'user', text);
  const ticket = await db.collection('tickets').doc(id).get();
  if (ticket.get('status') !== 'needs_input')
    return Response.json({ resumed: false });

  const comments = await db
    .collection('tickets')
    .doc(id)
    .collection('comments')
    .orderBy('createdAt')
    .get();
  const thread = comments.docs
    .map(doc => doc.data() as TicketComment)
    .map(c => `${c.author}: ${c.body}`)
    .join('\n\n');
  const runId = await enqueueRun(db, id, 'resume', { context: thread });
  await dispatch();
  return Response.json({ resumed: Boolean(runId) });
}
