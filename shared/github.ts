import { createAppAuth } from '@octokit/auth-app';
import { Octokit } from '@octokit/rest';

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

/** A short-lived token for git over HTTPS in one installation. */
export async function installationToken(
  installationId: number
): Promise<string> {
  const auth = createAppAuth({ ...appCredentials(), installationId });
  const result = await auth({ type: 'installation' });
  return result.token;
}

/** A short-lived token that can only read one repository's contents. */
export async function readOnlyRepoToken(
  installationId: number,
  repoFullName: string
): Promise<string> {
  const auth = createAppAuth({ ...appCredentials(), installationId });
  const result = await auth({
    type: 'installation',
    repositoryNames: [splitRepo(repoFullName).repo],
    permissions: { contents: 'read' },
  });
  return result.token;
}

export function splitRepo(fullName: string): { owner: string; repo: string } {
  const [owner, repo] = fullName.split('/');
  if (!owner || !repo) throw new Error(`Bad repository name: ${fullName}`);
  return { owner, repo };
}
