import { z } from 'zod';
import { HttpError } from '@shared/errors';
import { adminDb } from '@/lib/server/admin';
import { refineTicket } from '@/lib/server/claude';
import { route } from '@/lib/server/route';

const Body = z.object({
  title: z.string().trim().min(1).max(300),
  description: z.string().max(20000),
  repo: z.string().max(200),
  projectId: z.string().optional(),
});

/** LLM rewrites a rough ticket into a clear one. */
export const POST = route<Record<string, never>, z.infer<typeof Body>>(
  { body: Body },
  async ({ body }) => {
    if (body.projectId) {
      const snap = await adminDb()
        .collection('projects')
        .doc(body.projectId)
        .get();
      if (!snap.exists) throw new HttpError(404, 'Projektia ei löydy.');
    }
    try {
      return await refineTicket(body);
    } catch (error) {
      console.error('Refine failed', error);
      throw new HttpError(502, 'Hionta ei onnistunut.');
    }
  }
);
