import { z } from 'zod';
import { HttpError } from '@shared/errors';
import { loadTicket, transitionTicket } from '@shared/flow';
import { adminDb } from '@/lib/server/admin';
import { route } from '@/lib/server/route';
import { dispatch } from '@/lib/server/runs';

const Body = z.object({ status: z.enum(['backlog', 'done']) });

/**
 * Moves an idle ticket to Backlog or Done by hand. Done goes through the
 * server so tickets waiting for this one start.
 */
export const POST = route<{ id: string }, z.infer<typeof Body>>(
  { body: Body },
  async ({ params, body }) => {
    const db = adminDb();
    const loaded = await loadTicket(db, params.id);
    if (!loaded) throw new HttpError(404, 'Tikettiä ei löydy.');
    if (loaded.ticket.currentRunId) {
      throw new HttpError(409, 'Pysäytä agentti ensin.');
    }
    await transitionTicket(db, params.id, {
      status: body.status,
      order: Date.now(),
    });
    if (body.status === 'done') await dispatch();
    return { ok: true };
  }
);
