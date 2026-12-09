import { createAppAuth } from '@octokit/auth-app';
import { Octokit } from '@octokit/rest';
import type { TokenGrant, TokenRequest } from './runnerAuth.ts';

/** GitHub App credentials, read from the environment. */
export function appCredentials() {
  const appId = process.env.GITHUB_APP_ID;
  const privateKey = (process.env.GITHUB_APP_PRIVATE_KEY ?? '').replace(
    /\\n/g,
    '\n'
  );
  if (!appId || !privateKey) {
    throw new Error('GITHUB_APP_ID and GITHUB_APP_PRIVATE_KEY must be set.');
  }
  return { appId, privateKey };
}

/** Octokit authenticated as the app itself (JWT). */
export function appOctokit(): Octokit {
  return new Octokit({ authStrategy: createAppAuth, auth: appCredentials() });
}

/** Octokit authenticated as one installation of the app. */
export function installationOctokit(installationId: number): Octokit {
  return new Octokit({
    authStrategy: createAppAuth,
    auth: { ...appCredentials(), installationId },
  });
}

/**
 * A one-hour installation token limited to some repositories of one
 * installation and to the given permissions. Only the web app calls this;
 * the runner gets these through `/api/runner/token`.
 */
export async function scopedInstallationToken(
  request: TokenRequest
): Promise<TokenGrant> {
  const { data } = await appOctokit().apps.createInstallationAccessToken({
    installation_id: request.installationId,
    repositories: request.repositories.map(name => splitRepo(name).repo),
    permissions: request.permissions,
  });
  return { token: data.token, expiresAt: Date.parse(data.expires_at) };
}

/** Octokit authenticated with a token the runner was handed. */
export function tokenOctokit(token: string): Octokit {
  return new Octokit({ auth: token });
}

export function splitRepo(fullName: string): { owner: string; repo: string } {
  const [owner, repo] = fullName.split('/');
  if (!owner || !repo) throw new Error(`Bad repository name: ${fullName}`);
  return { owner, repo };
}
