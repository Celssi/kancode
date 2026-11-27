import { Storage } from '@google-cloud/storage';
import { ATTACHMENT_BUCKET } from '@shared/types';

let storage: Storage | null = null;

export function attachmentBucket() {
  storage ??= new Storage({
    projectId: process.env.RUNNER_PROJECT_ID || 'celssi',
  });
  return storage.bucket(ATTACHMENT_BUCKET);
}
