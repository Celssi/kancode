import { enqueueRun } from '@shared/flow';
import { adminDb } from '@/lib/server/admin';
import { allowedUser, unauthorized } from '@/lib/server/auth';
import { dispatch } from '@/lib/server/runs';

export async function POST(
  request: Request,
  ctx: { params: Promise<{ id: string }> }
) {
  if (!(await allowedUser(request))) return unauthorized();
  const { id } = await ctx.params;
  const db = adminDb();
  // A fresh start from the user: attempts and CI state start over.
  const runId = await enqueueRun(db, id, 'implement', { restart: true });
  if (!runId) {
    return Response.json(
      { error: 'Tiketillä on jo käynnissä oleva ajo.' },
      { status: 409 }
    );
  }
  await dispatch();
  return Response.json({ runId });
}
