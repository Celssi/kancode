import { HttpError } from '@shared/errors';
import { enqueueRun } from '@shared/flow';
import { adminDb } from '@/lib/server/admin';
import { route } from '@/lib/server/route';
import { dispatch } from '@/lib/server/runs';

/** Queues the agent for a ticket (Start / Run again). */
export const POST = route<{ id: string }>({}, async ({ params }) => {
  // A fresh start from the user: attempts and CI state start over.
  const runId = await enqueueRun(adminDb(), params.id, 'implement', {
    restart: true,
  });
  if (!runId) throw new HttpError(409, 'Tiketillä on jo käynnissä oleva ajo.');
  await dispatch();
  return { runId };
});
