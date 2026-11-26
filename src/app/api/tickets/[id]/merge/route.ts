import { mergeTicket } from '@shared/flow';
import { adminDb } from '@/lib/server/admin';
import { allowedUser, unauthorized } from '@/lib/server/auth';

export async function POST(
  request: Request,
  ctx: { params: Promise<{ id: string }> }
) {
  if (!(await allowedUser(request))) return unauthorized();
  const { id } = await ctx.params;
  await mergeTicket(adminDb(), id);
  return Response.json({ ok: true });
}
