import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { Storage } from '@google-cloud/storage';
import { ATTACHMENT_BUCKET } from '@shared/types';

/** Bucket lives in celssi (`RUNNER_PROJECT_ID`). */
const GCS_PROJECT = process.env.RUNNER_PROJECT_ID || 'celssi';

let storage: Storage | null = null;

/** Optional local disk (explicit opt-in only). Default is always GCS. */
export function localAttachmentsRoot(): string | null {
  const explicit = process.env.KANCODE_ATTACHMENTS_DIR?.trim();
  return explicit || null;
}

function localPath(objectPath: string): string {
  const root = localAttachmentsRoot();
  if (!root) throw new Error('Local attachments root is not configured');
  return join(root, objectPath);
}

/** Per-request; constructor alone does not set x-goog-user-project on uploads. */
function gcsUserProject(): string {
  return process.env.GCS_USER_PROJECT?.trim() || GCS_PROJECT;
}

export function attachmentBucket() {
  storage ??= new Storage({ projectId: GCS_PROJECT });
  return storage.bucket(ATTACHMENT_BUCKET);
}

export async function saveAttachmentBytes(
  objectPath: string,
  bytes: Buffer,
  contentType: string
): Promise<void> {
  const root = localAttachmentsRoot();
  if (root) {
    const file = localPath(objectPath);
    await mkdir(dirname(file), { recursive: true });
    await writeFile(file, bytes);
    return;
  }
  await attachmentBucket().file(objectPath).save(bytes, {
    contentType,
    resumable: false,
    userProject: gcsUserProject(),
  });
}

export async function readAttachmentBytes(objectPath: string): Promise<Buffer> {
  const root = localAttachmentsRoot();
  if (root) {
    return readFile(localPath(objectPath));
  }
  const [bytes] = await attachmentBucket()
    .file(objectPath)
    .download({ userProject: gcsUserProject() });
  return bytes;
}

export async function deleteAttachmentFile(objectPath: string): Promise<void> {
  const root = localAttachmentsRoot();
  if (root) {
    await rm(localPath(objectPath), { force: true });
    return;
  }
  await attachmentBucket()
    .file(objectPath)
    .delete({ ignoreNotFound: true, userProject: gcsUserProject() });
}

export async function deleteAttachmentPrefix(prefix: string): Promise<void> {
  const root = localAttachmentsRoot();
  if (root) {
    await rm(join(root, prefix), { recursive: true, force: true });
    return;
  }
  await attachmentBucket().deleteFiles({
    prefix,
    userProject: gcsUserProject(),
  });
}
