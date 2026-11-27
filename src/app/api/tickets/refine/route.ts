import { z } from 'zod';
import { HttpError } from '@shared/errors';
import { refineTicket } from '@/lib/server/claude';
import { route } from '@/lib/server/route';

const Body = z.object({
  title: z.string().trim().min(1).max(300),
  description: z.string().max(20000),
  repo: z.string().max(200),
});

/** Claude rewrites a rough ticket into a clear one. */
export const POST = route<Record<string, never>, z.infer<typeof Body>>(
  { body: Body },
  async ({ body }) => {
    try {
      return await refineTicket(body);
    } catch (error) {
      console.error('Refine failed', error);
      throw new HttpError(502, 'Hionta ei onnistunut.');
    }
  }
);
