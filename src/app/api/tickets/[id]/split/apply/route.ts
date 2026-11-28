import { z } from 'zod';
import { HttpError } from '@shared/errors';
import { addComment } from '@shared/flow';
import { newTicket } from '@shared/types';
import { adminDb } from '@/lib/server/admin';
import { route } from '@/lib/server/route';

const Body = z.object({
  tickets: z
    .array(
      z.object({
        title: z.string().trim().min(1).max(300),
        description: z.string().max(20000),
        priority: z.enum(['low', 'normal', 'high']),
      })
    )
    .min(1)
    .max(8),
});

/**
 * Creates the chosen parts of a split ticket in the backlog, in order, and
 * lists them on the original, which stays as it is.
 */
export const POST = route<{ id: string }, z.infer<typeof Body>>(
  { body: Body },
  async ({ params, body }) => {
    const db = adminDb();
    const parent = await db.collection('tickets').doc(params.id).get();
    if (!parent.exists) throw new HttpError(404, 'Tikettiä ei löydy.');
    const parentTitle = parent.get('title') as string;
    const projectId = parent.get('projectId') as string;

    const now = Date.now();
    const batch = db.batch();
    const refs = body.tickets.map((draft, index) => {
      const ref = db.collection('tickets').doc();
      batch.set(
        ref,
        newTicket(
          {
            projectId,
            title: draft.title,
            description: `${draft.description}\n\n_Osa tikettiä: ${parentTitle}_`,
            priority: draft.priority,
            status: 'backlog',
          },
          // Keeps the parts in the proposed order inside the column.
          now + index
        )
      );
      return ref;
    });
    await batch.commit();
    await addComment(
      db,
      params.id,
      'system',
      `Pilkottu ${refs.length} tikettiin:\n\n${body.tickets
        .map(t => `- ${t.title}`)
        .join('\n')}`
    );
    return { ids: refs.map(ref => ref.id) };
  }
);
