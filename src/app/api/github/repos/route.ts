import { appOctokit, installationOctokit } from '@shared/github';
import { allowedUser, unauthorized } from '@/lib/server/auth';

export interface RepoOption {
  fullName: string;
  installationId: number;
  defaultBranch: string;
  private: boolean;
}

/** Repositories the Kancode GitHub App can reach, plus its install link. */
export async function GET(request: Request) {
  if (!(await allowedUser(request))) return unauthorized();
  const slug = process.env.GITHUB_APP_SLUG ?? '';
  const installUrl = slug
    ? `https://github.com/apps/${slug}/installations/new`
    : null;
  try {
    const app = appOctokit();
    const installations = await app.paginate(app.apps.listInstallations, {
      per_page: 100,
    });
    const repos: RepoOption[] = [];
    for (const installation of installations) {
      const octokit = installationOctokit(installation.id);
      const list = await octokit.paginate(
        octokit.apps.listReposAccessibleToInstallation,
        { per_page: 100 }
      );
      for (const repo of list) {
        repos.push({
          fullName: repo.full_name,
          installationId: installation.id,
          defaultBranch: repo.default_branch,
          private: repo.private,
        });
      }
    }
    repos.sort((a, b) => a.fullName.localeCompare(b.fullName));
    return Response.json({ installUrl, repos });
  } catch (error) {
    console.error('Listing repos failed', error);
    return Response.json(
      {
        installUrl,
        repos: [],
        error: 'GitHub App -yhteys ei toimi. Tarkista asetukset.',
      },
      { status: 200 }
    );
  }
}
