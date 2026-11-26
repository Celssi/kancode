import { z } from 'zod';
import { allowedUser, unauthorized } from '@/lib/server/auth';
import { refineTicket } from '@/lib/server/claude';

const Body = z.object({
  title: z.string().trim().min(1).max(300),
  description: z.string().max(20000),
  repo: z.string().max(200),
});

export async function POST(request: Request) {
  if (!(await allowedUser(request))) return unauthorized();
  const parsed = Body.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return Response.json({ error: 'Virheellinen pyyntö.' }, { status: 400 });
  }
  try {
    return Response.json(await refineTicket(parsed.data));
  } catch (error) {
    console.error('Refine failed', error);
    return Response.json({ error: 'Hionta ei onnistunut.' }, { status: 502 });
  }
}
