import { copyFile, mkdir, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { Storage } from '@google-cloud/storage';
import {
  ATTACHMENT_BUCKET,
  type Ticket,
  type TicketAttachment,
} from '../../shared/types.ts';

function localAttachmentsRoot(): string | null {
  const explicit = process.env.KANCODE_ATTACHMENTS_DIR?.trim();
  return explicit || null;
}

function gcsUserProject(): string {
  return (
    process.env.GCS_USER_PROJECT?.trim() ||
    process.env.RUNNER_PROJECT_ID ||
    'celssi'
  );
}

/**
 * The local name of an attachment: its order, then the user's file name
 * (made safe), keeping the stored extension so the agent knows the type.
 * Pure.
 */
export function attachmentFileName(
  attachment: Pick<TicketAttachment, 'name' | 'path'>,
  index: number
): string {
  const ext = attachment.path.split('.').pop() ?? 'bin';
  const base = attachment.name
    .replace(/\.[^.]*$/, '')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^A-Za-z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60);
  return `${index + 1}-${base || 'liite'}.${ext}`;
}

/** Downloads the ticket's attachments into `dir` (next to, not inside, the repo). */
export async function downloadAttachments(
  ticket: Ticket,
  dir: string
): Promise<string[]> {
  const attachments = ticket.attachments ?? [];
  if (attachments.length === 0) return [];
  await rm(dir, { recursive: true, force: true });
  await mkdir(dir, { recursive: true });
  const files = attachments.map((attachment, index) => ({
    source: attachment.path,
    target: `${dir}/${attachmentFileName(attachment, index)}`,
  }));
  const localRoot = localAttachmentsRoot();
  if (localRoot) {
    await Promise.all(
      files.map(file => copyFile(join(localRoot, file.source), file.target))
    );
  } else {
    const gcsProject = process.env.RUNNER_PROJECT_ID || 'celssi';
    const bucket = new Storage({ projectId: gcsProject }).bucket(
      ATTACHMENT_BUCKET
    );
    const userProject = gcsUserProject();
    await Promise.all(
      files.map(file =>
        bucket
          .file(file.source)
          .download({ destination: file.target, userProject })
      )
    );
  }
  return files.map(file => file.target);
}
