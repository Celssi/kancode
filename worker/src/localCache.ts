import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import {
  deploymentRunnerExecutor,
  maxConcurrentRuns,
  type Env,
} from '../../shared/llm.ts';
import { referenceDir } from '../../shared/referenceRepos.ts';

/**
 * Whether this runner keeps checkouts between runs. Only the local runner
 * with one run at a time: Cloud Run starts from an empty container, and two
 * parallel runs on one checkout would overwrite each other. Pure.
 */
export function reusesCheckouts(env: Env): boolean {
  if (env.KANCODE_REUSE_CHECKOUT?.trim() === '0') return false;
  return (
    deploymentRunnerExecutor(env) === 'local' && maxConcurrentRuns(env) === 1
  );
}

/** Where the repo is checked out: one kept directory per repo when reused. Pure. */
export function checkoutDir(
  workdir: string,
  repoFullName: string,
  reuse: boolean
): string {
  if (!reuse) return workdir;
  return referenceDir(`${workdir}-repos`, repoFullName);
}

/** Files whose change means the setup commands must run again. */
export const SETUP_LOCK_FILES = [
  'package-lock.json',
  'npm-shrinkwrap.json',
  'pnpm-lock.yaml',
  'yarn.lock',
  'bun.lock',
  'bun.lockb',
  'requirements.txt',
  'poetry.lock',
  'uv.lock',
  'Pipfile.lock',
  'Gemfile.lock',
  'go.sum',
  'Cargo.lock',
  'composer.lock',
] as const;

/** Hash of the setup commands and lock files' contents. Pure. */
export function setupFingerprint(
  commands: readonly string[],
  lockFiles: readonly { name: string; content: Buffer | string }[]
): string {
  const hash = createHash('sha256');
  hash.update(JSON.stringify(commands));
  for (const file of lockFiles.toSorted((a, b) =>
    a.name.localeCompare(b.name)
  )) {
    hash.update(`\0${file.name}\0`);
    hash.update(file.content);
  }
  return hash.digest('hex');
}

/** Reads the lock files that exist in `dir` and returns their fingerprint. */
export async function readSetupFingerprint(
  dir: string,
  commands: readonly string[]
): Promise<string> {
  const files = await Promise.all(
    SETUP_LOCK_FILES.map(async name => {
      const content = await readFile(path.join(dir, name)).catch(() => null);
      return content ? { name, content } : null;
    })
  );
  return setupFingerprint(
    commands,
    files.filter(file => file !== null)
  );
}

/** Where the last successful setup's fingerprint is kept (outside the tree). */
export function setupStampPath(dir: string): string {
  return path.join(dir, '.git', 'kancode-setup-hash');
}
