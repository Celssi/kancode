import { randomUUID } from 'node:crypto';
import { FieldValue } from 'firebase-admin/firestore';
import {
  ATTACHMENT_TYPES,
  MAX_ATTACHMENT_BYTES,
  type TicketAttachment,
} from '@shared/types';
import { adminDb } from '@/lib/server/admin';
import { attachmentBucket } from '@/lib/server/attachments';
import { allowedUser, unauthorized } from '@/lib/server/auth';

const EXT: Record<string, string> = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/webp': 'webp',
  'image/gif': 'gif',
};

/**
 * Uploads one image. The body is the raw image bytes with its Content-Type;
 * the original file name comes in the X-File-Name header (URI-encoded).
 * (Multipart bodies are reserved for Next.js server actions.)
 */
export async function POST(
  request: Request,
  ctx: { params: Promise<{ id: string }> }
) {
  if (!(await allowedUser(request))) return unauthorized();
  const { id } = await ctx.params;
  const contentType = (request.headers.get('content-type') ?? '')
    .split(';')[0]
    .trim();
  if (!ATTACHMENT_TYPES.includes(contentType)) {
    return Response.json(
      { error: 'Vain kuvat (PNG, JPEG, WebP, GIF).' },
      { status: 400 }
    );
  }
  const declared = Number(request.headers.get('content-length') ?? '0');
  if (declared > MAX_ATTACHMENT_BYTES) {
    return Response.json(
      { error: 'Kuva on liian suuri (max 10 Mt).' },
      { status: 400 }
    );
  }
  const bytes = Buffer.from(await request.arrayBuffer());
  if (bytes.length === 0 || bytes.length > MAX_ATTACHMENT_BYTES) {
    return Response.json(
      { error: 'Kuva on tyhjä tai liian suuri (max 10 Mt).' },
      { status: 400 }
    );
  }
  const rawName = request.headers.get('x-file-name') ?? '';
  let name = '';
  try {
    name = decodeURIComponent(rawName).slice(0, 200);
  } catch {
    name = '';
  }
  const ticketRef = adminDb().collection('tickets').doc(id);
  if (!(await ticketRef.get()).exists) {
    return Response.json({ error: 'Tikettiä ei löydy.' }, { status: 404 });
  }

  const attachmentId = randomUUID();
  const path = `tickets/${id}/${attachmentId}.${EXT[contentType]}`;
  await attachmentBucket().file(path).save(bytes, {
    contentType,
    resumable: false,
  });
  const attachment: TicketAttachment = {
    id: attachmentId,
    name: name || `kuva.${EXT[contentType]}`,
    contentType,
    size: bytes.length,
    path,
    createdAt: Date.now(),
  };
  await ticketRef.update({
    attachments: FieldValue.arrayUnion(attachment),
    updatedAt: Date.now(),
  });
  return Response.json(attachment);
}
