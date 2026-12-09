import { HttpError } from '@shared/errors';
import { evaluateTicketCi } from '@shared/flow';
import { mayRequestCi } from '@shared/runnerAuth';
import { adminDb } from '@/lib/server/admin';
import { route } from '@/lib/server/route';
import { authorizedRun, RunnerRequest } from '@/lib/server/runnerAuth';
import { dispatch } from '@/lib/server/runs';

/**
 * A run that just opened or updated its PR asks for its CI to be read:
 * repos without CI merge now, a red result queues a fix. Merging needs the
 * GitHub App key, which only the web app has.
 */
export const POST = route(
  { auth: false, body: RunnerRequest },
  async ({ request, body }) => {
    const run = await authorizedRun(request, body.runId);
    if (!mayRequestCi(run, Date.now())) {
      throw new HttpError(409, 'Ajo ei ole juuri valmistunut.');
    }
    await evaluateTicketCi(adminDb(), run.ticketId);
    // A red result queued a fix run.
    await dispatch();
    return { ok: true };
  }
);
