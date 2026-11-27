import { mkdir, rm } from 'node:fs/promises';
import { Storage } from '@google-cloud/storage';
import { ATTACHMENT_BUCKET, type Ticket } from '../../shared/types.ts';

/** Downloads the ticket's images into `dir` (next to, not inside, the repo). */
export async function downloadAttachments(
  ticket: Ticket,
  dir: string
): Promise<string[]> {
  const attachments = ticket.attachments ?? [];
  if (attachments.length === 0) return [];
  await rm(dir, { recursive: true, force: true });
  await mkdir(dir, { recursive: true });
  const bucket = new Storage().bucket(ATTACHMENT_BUCKET);
  const files = attachments.map((attachment, index) => {
    const ext = attachment.path.split('.').pop() ?? 'png';
    return {
      source: attachment.path,
      target: `${dir}/${index + 1}-${attachment.id.slice(0, 8)}.${ext}`,
    };
  });
  await Promise.all(
    files.map(file =>
      bucket.file(file.source).download({ destination: file.target })
    )
  );
  return files.map(file => file.target);
}
