import { ExecutionsClient } from '@google-cloud/run';
import { transitionTicket } from '@shared/flow';
import { adminDb } from '@/lib/server/admin';
import { route } from '@/lib/server/route';
import { dispatch } from '@/lib/server/runs';

/** Stops the ticket's active run and returns the ticket to the backlog. */
export const POST = route<{ id: string }>({}, async ({ params }) => {
  const db = adminDb();
  const ticket = await db.collection('tickets').doc(params.id).get();
  const runId = ticket.get('currentRunId') as string | null | undefined;
  if (runId) {
    const runRef = db.collection('runs').doc(runId);
    const run = await runRef.get();
    const executionName = run.get('executionName') as string | null;
    if (executionName) {
      await new ExecutionsClient()
        .cancelExecution({ name: executionName })
        // The execution may have finished already; the run is closed below.
        .catch(error => console.error('Cancel failed', error));
    }
    if (['queued', 'running'].includes(run.get('status') as string)) {
      await runRef.update({
        status: 'failed',
        error: 'Peruttu.',
        finishedAt: Date.now(),
      });
    }
  }
  await transitionTicket(
    db,
    params.id,
    { status: 'backlog', currentRunId: null },
    'Ajo peruttiin.'
  );
  await dispatch();
  return { ok: true };
});
