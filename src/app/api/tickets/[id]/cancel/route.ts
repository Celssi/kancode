import { ExecutionsClient } from '@google-cloud/run';
import { addComment } from '@shared/flow';
import { adminDb } from '@/lib/server/admin';
import { allowedUser, unauthorized } from '@/lib/server/auth';
import { dispatch } from '@/lib/server/runs';

/** Stops the ticket's active run and returns the ticket to Todo. */
export async function POST(
  request: Request,
  ctx: { params: Promise<{ id: string }> }
) {
  if (!(await allowedUser(request))) return unauthorized();
  const { id } = await ctx.params;
  const db = adminDb();
  const ticketRef = db.collection('tickets').doc(id);
  const runId = (await ticketRef.get()).get('currentRunId') as string | null;
  if (runId) {
    const runRef = db.collection('runs').doc(runId);
    const run = await runRef.get();
    const executionName = run.get('executionName') as string | null;
    if (executionName) {
      await new ExecutionsClient()
        .cancelExecution({ name: executionName })
        .catch(error => console.error('Cancel failed', error));
    }
    if (['queued', 'running'].includes(run.get('status'))) {
      await runRef.update({
        status: 'failed',
        error: 'Peruttu.',
        finishedAt: Date.now(),
      });
    }
  }
  await ticketRef.update({
    status: 'backlog',
    currentRunId: null,
    updatedAt: Date.now(),
  });
  await addComment(db, id, 'system', 'Ajo peruttiin.');
  await dispatch();
  return Response.json({ ok: true });
}
