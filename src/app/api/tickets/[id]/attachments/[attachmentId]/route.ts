import { FieldValue } from 'firebase-admin/firestore';
import type { TicketAttachment } from '@shared/types';
import { adminDb } from '@/lib/server/admin';
import { attachmentBucket } from '@/lib/server/attachments';
import { route } from '@/lib/server/route';

type Params = { id: string; attachmentId: string };

async function find(id: string, attachmentId: string) {
  const ref = adminDb().collection('tickets').doc(id);
  const attachments = ((await ref.get()).get('attachments') ??
    []) as TicketAttachment[];
  return {
    ref,
    attachment: attachments.find(a => a.id === attachmentId) ?? null,
  };
}

/** Streams the attachment to the signed-in user. */
export const GET = route<Params>({}, async ({ params }) => {
  const { attachment } = await find(params.id, params.attachmentId);
  if (!attachment) return new Response('Not found', { status: 404 });
  const [bytes] = await attachmentBucket().file(attachment.path).download();
  return new Response(new Uint8Array(bytes), {
    headers: {
      'Content-Type': attachment.contentType,
      'Cache-Control': 'private, max-age=86400, immutable',
      // The stored type only: the browser may not guess another.
      'Content-Disposition': `inline; filename*=UTF-8''${encodeURIComponent(attachment.name)}`,
      'X-Content-Type-Options': 'nosniff',
    },
  });
});

/** Removes the attachment from the ticket and from storage. */
export const DELETE = route<Params>({}, async ({ params }) => {
  const { ref, attachment } = await find(params.id, params.attachmentId);
  if (!attachment) return { ok: true };
  await ref.update({
    attachments: FieldValue.arrayRemove(attachment),
    updatedAt: Date.now(),
  });
  await attachmentBucket()
    .file(attachment.path)
    .delete({ ignoreNotFound: true });
  return { ok: true };
});
