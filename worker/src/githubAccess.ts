import { tokenOctokit } from '../../shared/github.ts';
import {
  RUNNER_SECRET_ENV,
  tokenFresh,
  type RunnerTokens,
  type TokenGrant,
} from '../../shared/runnerAuth.ts';
import { APP_URL, RUN_ID } from './config.ts';

/**
 * GitHub access for this run. The runner has no GitHub App key: the web app
 * hands out installation tokens scoped to the run's repos, in exchange for
 * the secret it minted when it dispatched the run. Tokens live an hour, so
 * they are fetched again shortly before they expire.
 */

const SECRET = process.env[RUNNER_SECRET_ENV] ?? '';
// The agent and the project's commands must not inherit it (childEnv).
delete process.env[RUNNER_SECRET_ENV];

let cached: RunnerTokens | null = null;
let pending: Promise<RunnerTokens> | null = null;

async function callRunnerApi(path: string): Promise<Response> {
  if (!SECRET) {
    throw new Error(
      `${RUNNER_SECRET_ENV} puuttuu: ajo pitää käynnistää dispatcherin kautta.`
    );
  }
  const response = await fetch(`${APP_URL}/api/runner/${path}`, {
    method: 'POST',
    headers: {
      authorization: `Bearer ${SECRET}`,
      'content-type': 'application/json',
    },
    body: JSON.stringify({ runId: RUN_ID }),
    signal: AbortSignal.timeout(60_000),
  });
  if (!response.ok) {
    const text = await response.text().catch(() => '');
    throw new Error(
      `Kancoden ${path}-kutsu epäonnistui (${response.status}): ${text.slice(0, 300)}`
    );
  }
  return response;
}

async function fetchTokens(): Promise<RunnerTokens> {
  const response = await callRunnerApi('token');
  return (await response.json()) as RunnerTokens;
}

/** The run's tokens, fetched again when the repo token is about to expire. */
async function tokens(): Promise<RunnerTokens> {
  if (tokenFresh(cached?.repo, Date.now()) && cached) return cached;
  pending ??= fetchTokens().finally(() => {
    pending = null;
  });
  cached = await pending;
  return cached;
}

/** A token for the run's own repo: push and pull requests. */
export async function repoToken(): Promise<string> {
  return (await tokens()).repo.token;
}

/** Octokit for the run's own repo. */
export async function repoOctokit() {
  return tokenOctokit(await repoToken());
}

/** A read-only token for a reference repo, or null if the run may not read it. */
export async function referenceToken(
  repoFullName: string
): Promise<string | null> {
  const grant: TokenGrant | undefined = (await tokens()).references[
    repoFullName.toLowerCase()
  ];
  return grant?.token ?? null;
}

/**
 * Asks the web app to read the PR's CI and act on it (merge, fix run).
 * Merging needs the App key, which only the web app holds.
 */
export async function requestCiEvaluation(): Promise<void> {
  await callRunnerApi('ci');
}
