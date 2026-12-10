import { z } from 'zod';
import { HttpError } from '@shared/errors';
import { docOf } from '@shared/firestore';
import { runTargetFor } from '@shared/llm';
import {
  APP_SETTINGS_PATH,
  type AppSettings,
  type Ticket,
} from '@shared/types';
import { adminDb } from '@/lib/server/admin';
import { route } from '@/lib/server/route';
import { dispatch } from '@/lib/server/runs';

const Body = z.object({ target: z.enum(['cloud_run', 'local']).nullable() });

/** Firestore `in` queries take at most 30 values. */
const IN_LIMIT = 30;

/**
 * Sets where a ticket's runs go (Pilvi / Lokaali, or null to follow the
 * toggle). A split parent passes it to its parts, and queued runs of those
 * tickets move at once.
 */
export const POST = route<{ id: string }, z.infer<typeof Body>>(
  { body: Body },
  async ({ params, body }) => {
    const db = adminDb();
    const snap = await db.collection('tickets').doc(params.id).get();
    if (!snap.exists) throw new HttpError(404, 'Tikettiä ei löydy.');
    const ticket = docOf<Ticket>(snap);
    const ids = [ticket.id, ...(ticket.splitIntoTicketIds ?? [])];
    const now = Date.now();

    const batch = db.batch();
    for (const id of ids) {
      batch.update(db.collection('tickets').doc(id), {
        runnerTarget: body.target,
        updatedAt: now,
      });
    }

    const settings = (await db.doc(APP_SETTINGS_PATH).get()).data() as
      AppSettings | undefined;
    const executor = runTargetFor(settings, { runnerTarget: body.target });
    for (let i = 0; i < ids.length; i += IN_LIMIT) {
      // react-doctor-disable-next-line react-doctor/async-await-in-loop
      const queued = await db
        .collection('runs')
        .where('ticketId', 'in', ids.slice(i, i + IN_LIMIT))
        .where('status', '==', 'queued')
        .get();
      for (const run of queued.docs) {
        batch.update(run.ref, {
          runnerExecutor: executor,
          targetFromTicket: body.target !== null,
        });
      }
    }
    await batch.commit();
    await dispatch();
    return { ok: true };
  }
);
