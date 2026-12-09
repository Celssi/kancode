import { randomUUID } from 'node:crypto';
import { FieldValue } from 'firebase-admin/firestore';
import { MAX_ATTACHMENT_BYTES, type TicketAttachment } from '@shared/types';
import { attachmentType, extensionFor } from '@shared/attachments';
import { adminDb } from '@/lib/server/admin';
import { saveAttachmentBytes } from '@/lib/server/attachments';
import { route } from '@/lib/server/route';
import { HttpError } from '@shared/errors';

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
 * Uploads one attachment (an image or a document). The body is the raw
 * bytes with its Content-Type;
 * the original file name comes in the X-File-Name header (URI-encoded).
 * (Multipart bodies are reserved for Next.js server actions.)
 */
export const POST = route<{ id: string }>({}, async ({ request, params }) => {
  const { id } = params;
  const [declaredType = ''] = (request.headers.get('content-type') ?? '')
    .split(';')
    .map(part => part.trim());
  const name = fileName(request.headers.get('x-file-name'));
  const contentType = attachmentType(name, declaredType);
  const ext = contentType ? extensionFor(contentType) : null;
  if (!contentType || !ext) {
    throw new HttpError(
      400,
      'Tuetut liitteet: kuvat, PDF, teksti, loki, Markdown, CSV, JSON ja YAML.'
    );
  }
  const declared = Number(request.headers.get('content-length') ?? '0');
  if (declared > MAX_ATTACHMENT_BYTES) {
    throw new HttpError(400, 'Liite on liian suuri (max 10 Mt).');
  }
  const bytes = Buffer.from(await request.arrayBuffer());
  if (bytes.length === 0 || bytes.length > MAX_ATTACHMENT_BYTES) {
    throw new HttpError(400, 'Liite on tyhjä tai liian suuri (max 10 Mt).');
  }
  const ticketRef = adminDb().collection('tickets').doc(id);
  if (!(await ticketRef.get()).exists) {
    throw new HttpError(404, 'Tikettiä ei löydy.');
  }

  const attachmentId = randomUUID();
  const path = `tickets/${id}/${attachmentId}.${ext}`;
  try {
    await saveAttachmentBytes(path, bytes, contentType);
  } catch (error) {
    const reason =
      typeof error === 'object' &&
      error !== null &&
      'errors' in error &&
      Array.isArray((error as { errors: { message?: string }[] }).errors)
        ? (error as { errors: { message?: string }[] }).errors[0]?.message
        : undefined;
    if (reason?.includes('billing account')) {
      throw new HttpError(
        503,
        'Liitteen tallennus epäonnistui (GCS-laskutus projektissa celssi). Tiketti voidaan silti luoda ilman liitettä.'
      );
    }
    throw error;
  }
  const attachment: TicketAttachment = {
    id: attachmentId,
    name: name || `liite.${ext}`,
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
