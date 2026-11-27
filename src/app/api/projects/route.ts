import { z } from 'zod';
import { HttpError } from '@shared/errors';
import { installationOctokit, splitRepo } from '@shared/github';
import type { Project } from '@shared/types';
import { adminDb } from '@/lib/server/admin';
import { route } from '@/lib/server/route';

const CreateProject = z.object({
  repoFullName: z.string().regex(/^[\w.-]+\/[\w.-]+$/),
  installationId: z.number().int().positive(),
  name: z.string().trim().min(1).max(80).optional(),
});

async function defaultBranchOf(installationId: number, repoFullName: string) {
  const { owner, repo } = splitRepo(repoFullName);
  try {
    const { data } = await installationOctokit(installationId).repos.get({
      owner,
      repo,
    });
    return data.default_branch;
  } catch (error) {
    console.error('Repo lookup failed', error);
    throw new HttpError(403, 'Repoon ei ole pääsyä.');
  }
}

/** Connects a repository as a Kancode project. */
export const POST = route<Record<string, never>, z.infer<typeof CreateProject>>(
  { body: CreateProject },
  async ({ body }) => {
    const { repoFullName, installationId } = body;
    const defaultBranch = await defaultBranchOf(installationId, repoFullName);

    const db = adminDb();
    const existing = await db
      .collection('projects')
      .where('repoFullName', '==', repoFullName)
      .limit(1)
      .get();
    const found = existing.docs[0];
    if (found) return { id: found.id };

    const project: Omit<Project, 'id'> = {
      name: body.name ?? splitRepo(repoFullName).repo,
      repoFullName,
      installationId,
      defaultBranch,
      setupCommands: [],
      testCommands: [],
      mergePolicy: 'auto',
      agentNotes: '',
      createdAt: Date.now(),
    };
    const ref = await db.collection('projects').add(project);
    return { id: ref.id };
  }
);
