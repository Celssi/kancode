import { z } from 'zod';
import { HttpError } from '@shared/errors';
import { docOf } from '@shared/firestore';
import { runnerSecretMatches } from '@shared/runnerAuth';
import type { Run } from '@shared/types';
import { adminDb } from '@/lib/server/admin';

/** Body of the runner's calls. */
export const RunnerRequest = z.object({
  runId: z.string().regex(/^[A-Za-z0-9_-]{1,128}$/),
});

/**
 * The run whose secret the caller holds (`Authorization: Bearer <secret>`).
 * Throws 401 for anything else, without saying which part was wrong.
 */
export async function authorizedRun(
  request: Request,
  runId: string
): Promise<Run & { heartbeatAt?: number | null }> {
  const header = request.headers.get('authorization') ?? '';
  const secret = header.startsWith('Bearer ') ? header.slice(7).trim() : '';
  const runRef = adminDb().collection('runs').doc(runId);
  const [snap, authSnap] = await Promise.all([
    runRef.get(),
    runRef.collection('private').doc('auth').get(),
  ]);
  const hash =
    (authSnap.get('hash') as string | null | undefined) ??
    (snap.get('runnerSecretHash') as string | null | undefined);
  if (!snap.exists || !runnerSecretMatches(hash, secret)) {
    throw new HttpError(401, 'Unauthorized');
  }
  return {
    ...docOf<Run>(snap),
    heartbeatAt: snap.get('heartbeatAt') as number | null | undefined,
  };
}
