import { z } from 'zod';
import { HttpError } from '@shared/errors';
import { docOf } from '@shared/firestore';
import type { Project } from '@shared/types';
import { adminDb } from '@/lib/server/admin';
import { refineTicket } from '@/lib/server/claude';
import { route } from '@/lib/server/route';

const Body = z.object({
  title: z.string().trim().min(1).max(300),
  description: z.string().max(20000),
  repo: z.string().max(200),
  projectId: z.string().optional(),
});

/** Claude rewrites a rough ticket into a clear one. */
export const POST = route<Record<string, never>, z.infer<typeof Body>>(
  { body: Body },
  async ({ body }) => {
    let project: Pick<Project, 'agentModel' | 'agentLlmProvider'> | null = null;
    if (body.projectId) {
      const snap = await adminDb()
        .collection('projects')
        .doc(body.projectId)
        .get();
      if (!snap.exists) throw new HttpError(404, 'Projektia ei löydy.');
      const loaded = docOf<Project>(snap);
      project = {
        agentModel: loaded.agentModel,
        agentLlmProvider: loaded.agentLlmProvider,
      };
    }
    try {
      return await refineTicket({ ...body, project });
    } catch (error) {
      console.error('Refine failed', error);
      throw new HttpError(502, 'Hionta ei onnistunut.');
    }
  }
);
