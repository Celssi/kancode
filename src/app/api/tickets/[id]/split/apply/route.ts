import { z } from 'zod';
import { HttpError } from '@shared/errors';
import { addComment, enqueueRun, transitionTicket } from '@shared/flow';
import { splitSharedBranchForParent } from '@shared/splitChain';
import { newTicket } from '@shared/types';
import { adminDb } from '@/lib/server/admin';
import { dispatch } from '@/lib/server/runs';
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
    const sharedBranch = splitSharedBranchForParent({
      id: params.id,
      title: parentTitle,
      splitSharedBranch: parent.get('splitSharedBranch') as string | null,
    });
    const batch = db.batch();
    let previousId: string | null = null;
    const refs = body.tickets.map((draft, index) => {
      const ref = db.collection('tickets').doc();
      const doc = newTicket(
        {
          projectId,
          title: draft.title,
          description: `${draft.description}\n\n_Osa tikettiä: ${parentTitle}_`,
          priority: draft.priority,
          status: 'todo',
        },
        now + index
      );
      batch.set(ref, {
        ...doc,
        splitFromTicketId: params.id,
        branch: sharedBranch,
        ...(previousId ? { blockedBy: [previousId] } : {}),
      });
      previousId = ref.id;
      return ref;
    });
    const partIds = refs.map(ref => ref.id);
    batch.update(db.collection('tickets').doc(params.id), {
      splitIntoTicketIds: partIds,
      splitSharedBranch: sharedBranch,
      branch: sharedBranch,
      updatedAt: now,
    });
    await batch.commit();
    await transitionTicket(
      db,
      params.id,
      { status: 'backlog', currentRunId: null },
      'Pilkottu osiin; ajetaan osat blockedBy-ketjussa.'
    );
    await addComment(
      db,
      params.id,
      'system',
      `Pilkottu ${refs.length} tikettiin (ketjutettu, ensimmäinen jonoon):\n\n${body.tickets
        .map(t => `- ${t.title}`)
        .join('\n')}`
    );
    const runId = await enqueueRun(
      db,
      refs[0]!.id,
      'implement',
      {},
      process.env
    );
    await dispatch();
    return { ids: refs.map(ref => ref.id), queuedRunId: runId };
  }
);
