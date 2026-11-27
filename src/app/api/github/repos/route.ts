import { appOctokit, installationOctokit } from '@shared/github';
import { route } from '@/lib/server/route';

export interface RepoOption {
  fullName: string;
  installationId: number;
  defaultBranch: string;
  private: boolean;
}

/** Repositories the Kancode GitHub App can reach, plus its install link. */
export const GET = route({}, async () => {
  const slug = process.env.GITHUB_APP_SLUG ?? '';
  const installUrl = slug
    ? `https://github.com/apps/${slug}/installations/new`
    : null;
  try {
    const app = appOctokit();
    const installations = await app.paginate(app.apps.listInstallations, {
      per_page: 100,
    });
    const perInstallation = await Promise.all(
      installations.map(async installation => {
        const octokit = installationOctokit(installation.id);
        const list = await octokit.paginate(
          octokit.apps.listReposAccessibleToInstallation,
          { per_page: 100 }
        );
        return list.map((repo): RepoOption => ({
          fullName: repo.full_name,
          installationId: installation.id,
          defaultBranch: repo.default_branch,
          private: repo.private,
        }));
      })
    );
    const repos = perInstallation.flat();
    repos.sort((a, b) => a.fullName.localeCompare(b.fullName));
    return { installUrl, repos };
  } catch (error) {
    console.error('Listing repos failed', error);
    return Response.json(
      {
        installUrl,
        repos: [],
        error: 'GitHub App -yhteys ei toimi. Tarkista asetukset.',
      },
      { status: 502 }
    );
  }
});
