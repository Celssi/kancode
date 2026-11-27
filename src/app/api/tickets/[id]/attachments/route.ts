import { randomUUID } from 'node:crypto';
import { FieldValue } from 'firebase-admin/firestore';
import {
  ATTACHMENT_TYPES,
  MAX_ATTACHMENT_BYTES,
  type TicketAttachment,
} from '@shared/types';
import { adminDb } from '@/lib/server/admin';
import { attachmentBucket } from '@/lib/server/attachments';
import { route } from '@/lib/server/route';
import { HttpError } from '@shared/errors';

const EXT: Record<string, string> = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/webp': 'webp',
  'image/gif': 'gif',
};

/** The original file name from the URI-encoded header, or '' when bad. */
function fileName(header: string | null): string {
  try {
    return decodeURIComponent(header ?? '').slice(0, 200);
  } catch {
    // Malformed percent-encoding: fall back to the default name.
    return '';
  }
}

/**
 * Uploads one image. The body is the raw image bytes with its Content-Type;
 * the original file name comes in the X-File-Name header (URI-encoded).
 * (Multipart bodies are reserved for Next.js server actions.)
 */
export const POST = route<{ id: string }>({}, async ({ request, params }) => {
  const { id } = params;
  const [contentType = ''] = (request.headers.get('content-type') ?? '')
    .split(';')
    .map(part => part.trim());
  const ext = EXT[contentType];
  if (!ATTACHMENT_TYPES.includes(contentType) || !ext) {
    throw new HttpError(400, 'Vain kuvat (PNG, JPEG, WebP, GIF).');
  }
  const declared = Number(request.headers.get('content-length') ?? '0');
  if (declared > MAX_ATTACHMENT_BYTES) {
    throw new HttpError(400, 'Kuva on liian suuri (max 10 Mt).');
  }
  const bytes = Buffer.from(await request.arrayBuffer());
  if (bytes.length === 0 || bytes.length > MAX_ATTACHMENT_BYTES) {
    throw new HttpError(400, 'Kuva on tyhjä tai liian suuri (max 10 Mt).');
  }
  const name = fileName(request.headers.get('x-file-name'));
  const ticketRef = adminDb().collection('tickets').doc(id);
  if (!(await ticketRef.get()).exists) {
    throw new HttpError(404, 'Tikettiä ei löydy.');
  }

  const attachmentId = randomUUID();
  const path = `tickets/${id}/${attachmentId}.${ext}`;
  await attachmentBucket().file(path).save(bytes, {
    contentType,
    resumable: false,
  });
  const attachment: TicketAttachment = {
    id: attachmentId,
    name: name || `kuva.${ext}`,
    contentType,
    size: bytes.length,
    path,
    createdAt: Date.now(),
  };
  await ticketRef.update({
    attachments: FieldValue.arrayUnion(attachment),
    updatedAt: Date.now(),
  });
  return attachment;
});
