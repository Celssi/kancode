import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { isValidRepoName } from './referenceRepos.ts';
import { runStillActive, type Run } from './types.ts';

/**
 * The runner holds no GitHub App key. Each execution gets a random secret
 * when it is dispatched (only its hash is stored, in a server-only doc) and trades it
 * at the web app for installation tokens scoped to the run's repositories.
 * The agent can read the runner's environment, so the secret is worth no
 * more than the run's own repos, and only while the run is going.
 */

/** Env var that carries the run's secret to the runner. Named so `agentEnv` drops it. */
export const RUNNER_SECRET_ENV = 'KANCODE_RUNNER_SECRET';

/** How long after a run finished it may still ask for its CI evaluation. */
export const CI_REQUEST_WINDOW_MS = 15 * 60 * 1000;

/** Refresh a token this long before GitHub expires it (tokens live 1 h). */
export const TOKEN_REFRESH_MARGIN_MS = 10 * 60 * 1000;

export function hashRunnerSecret(secret: string): string {
  return createHash('sha256').update(secret).digest('hex');
}

/** A new secret and the hash stored on the run. */
export function newRunnerSecret(): { secret: string; hash: string } {
  const secret = randomBytes(32).toString('base64url');
  return { secret, hash: hashRunnerSecret(secret) };
}

/** Whether `secret` is the one minted for the run. Constant time. Pure. */
export function runnerSecretMatches(
  storedHash: string | null | undefined,
  secret: string
): boolean {
  if (!storedHash || !secret) return false;
  const given = Buffer.from(hashRunnerSecret(secret), 'hex');
  const stored = Buffer.from(storedHash, 'hex');
  return given.length === stored.length && timingSafeEqual(given, stored);
}

type RunState = Pick<Run, 'status' | 'startedAt' | 'finishedAt'> & {
  heartbeatAt?: number | null;
};

/** A running run with a live heartbeat may have tokens. Pure. */
export function mayGrantTokens(run: RunState, now: number): boolean {
  return run.status === 'running' && runStillActive(run, now);
}

/** A run that just succeeded may ask the web app to read its PR's CI. Pure. */
export function mayRequestCi(run: RunState, now: number): boolean {
  return (
    run.status === 'succeeded' &&
    typeof run.finishedAt === 'number' &&
    now - run.finishedAt <= CI_REQUEST_WINDOW_MS
  );
}

/** GitHub App permissions, as `createInstallationAccessToken` takes them. */
export type TokenPermissions = Record<string, 'read' | 'write'>;

/** Push the branch, open and update the PR, comment and review on it. */
export const REPO_PERMISSIONS: TokenPermissions = {
  contents: 'write',
  pull_requests: 'write',
  metadata: 'read',
};

/** Clone only. */
export const REFERENCE_PERMISSIONS: TokenPermissions = {
  contents: 'read',
  metadata: 'read',
};

export interface TokenRequest {
  installationId: number;
  /** `owner/repo` names; GitHub takes the repo part, all in one installation. */
  repositories: string[];
  permissions: TokenPermissions;
}

interface ScopeProject {
  repoFullName: string;
  installationId: number;
}

/**
 * The tokens one run gets: its own repo with write access, and reference
 * repos read-only, one token per installation. References that are not
 * connected projects, or are the run's own repo, are left out. Pure.
 */
export function runnerTokenRequests(
  project: ScopeProject,
  references: readonly string[],
  projects: readonly ScopeProject[]
): { repo: TokenRequest; references: TokenRequest[] } {
  const own = project.repoFullName.toLowerCase();
  const byRepo = new Map(
    projects.map(item => [item.repoFullName.toLowerCase(), item])
  );
  const byInstallation = new Map<number, Set<string>>();
  for (const name of references) {
    const ref = byRepo.get(name.toLowerCase());
    if (!ref || !isValidRepoName(ref.repoFullName)) continue;
    if (ref.repoFullName.toLowerCase() === own) continue;
    const names = byInstallation.get(ref.installationId) ?? new Set();
    names.add(ref.repoFullName);
    byInstallation.set(ref.installationId, names);
  }
  return {
    repo: {
      installationId: project.installationId,
      repositories: [project.repoFullName],
      permissions: REPO_PERMISSIONS,
    },
    references: [...byInstallation].map(([installationId, names]) => ({
      installationId,
      repositories: [...names],
      permissions: REFERENCE_PERMISSIONS,
    })),
  };
}

/** A token the web app handed to the runner. */
export interface TokenGrant {
  token: string;
  /** Epoch ms. */
  expiresAt: number;
}

/** What `/api/runner/token` answers. Reference keys are lower-case `owner/repo`. */
export interface RunnerTokens {
  repo: TokenGrant;
  references: Record<string, TokenGrant>;
}

/** Whether a cached token still has enough life left to use. Pure. */
export function tokenFresh(
  grant: TokenGrant | null | undefined,
  now: number
): grant is TokenGrant {
  return grant != null && grant.expiresAt - now > TOKEN_REFRESH_MARGIN_MS;
}
