import { FieldValue } from 'firebase-admin/firestore';
import type { TicketAttachment } from '@shared/types';
import { adminDb } from '@/lib/server/admin';
import { attachmentBucket } from '@/lib/server/attachments';
import { allowedUser, unauthorized } from '@/lib/server/auth';

type Ctx = { params: Promise<{ id: string; attachmentId: string }> };

async function find(id: string, attachmentId: string) {
  const ref = adminDb().collection('tickets').doc(id);
  const attachments = ((await ref.get()).get('attachments') ??
    []) as TicketAttachment[];
  return {
    ref,
    attachment: attachments.find(a => a.id === attachmentId) ?? null,
  };
}

/** Streams the image to the signed-in user. */
export async function GET(request: Request, ctx: Ctx) {
  if (!(await allowedUser(request))) return unauthorized();
  const { id, attachmentId } = await ctx.params;
  const { attachment } = await find(id, attachmentId);
  if (!attachment) return new Response('Not found', { status: 404 });
  const [bytes] = await attachmentBucket().file(attachment.path).download();
  return new Response(new Uint8Array(bytes), {
    headers: {
      'Content-Type': attachment.contentType,
      'Cache-Control': 'private, max-age=86400, immutable',
    },
  });
}

export async function DELETE(request: Request, ctx: Ctx) {
  if (!(await allowedUser(request))) return unauthorized();
  const { id, attachmentId } = await ctx.params;
  const { ref, attachment } = await find(id, attachmentId);
  if (!attachment) return Response.json({ ok: true });
  await ref.update({
    attachments: FieldValue.arrayRemove(attachment),
    updatedAt: Date.now(),
  });
  await attachmentBucket()
    .file(attachment.path)
    .delete({ ignoreNotFound: true });
  return Response.json({ ok: true });
}
