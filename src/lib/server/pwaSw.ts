import { readFileSync } from 'node:fs';
import path from 'node:path';

const CACHE_NAME_PATTERN = /const CACHE_NAME = ['"][^'"]+['"];/;

/**
 * Identity of this running deploy. Cloud Run sets K_REVISION on every
 * revision, including one built without the old cache-stamp script.
 */
export function deploymentRevision(
  env: NodeJS.ProcessEnv = process.env
): string {
  // Bracket access stays a runtime read. Dot access can be inlined at build.
  const revision = env['K_REVISION']?.trim();
  if (revision) return revision;
  try {
    const id = readFileSync(
      path.join(process.cwd(), '.next', 'BUILD_ID'),
      'utf8'
    ).trim();
    if (id) return id;
  } catch {
    // next dev has no build id yet.
  }
  return 'dev';
}

/** Puts the deploy id into the service worker as a single-quoted string. */
export function stampServiceWorker(source: string, revision: string): string {
  const safe = revision.replace(/[^a-zA-Z0-9._-]/g, '') || 'dev';
  if (!CACHE_NAME_PATTERN.test(source)) {
    throw new Error('public/sw.js is missing CACHE_NAME');
  }
  return source.replace(CACHE_NAME_PATTERN, `const CACHE_NAME = '${safe}';`);
}

export function serviceWorkerResponse(
  env: NodeJS.ProcessEnv = process.env
): Response {
  const source = readFileSync(
    path.join(process.cwd(), 'public', 'sw.js'),
    'utf8'
  );
  return new Response(stampServiceWorker(source, deploymentRevision(env)), {
    headers: {
      'Content-Type': 'application/javascript; charset=utf-8',
      'Cache-Control': 'no-cache, no-store, must-revalidate',
      'Service-Worker-Allowed': '/',
    },
  });
}
