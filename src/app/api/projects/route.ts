import { z } from 'zod';
import { installationOctokit, splitRepo } from '@shared/github';
import type { Project } from '@shared/types';
import { adminDb } from '@/lib/server/admin';
import { allowedUser, unauthorized } from '@/lib/server/auth';

const CreateProject = z.object({
  repoFullName: z.string().regex(/^[\w.-]+\/[\w.-]+$/),
  installationId: z.number().int().positive(),
  name: z.string().trim().min(1).max(80).optional(),
});

/** Connects a repository as a Kancode project. */
export async function POST(request: Request) {
  if (!(await allowedUser(request))) return unauthorized();
  const parsed = CreateProject.safeParse(
    await request.json().catch(() => null)
  );
  if (!parsed.success) {
    return Response.json({ error: 'Virheellinen pyyntö.' }, { status: 400 });
  }
  const { repoFullName, installationId } = parsed.data;
  const { owner, repo } = splitRepo(repoFullName);
  let defaultBranch: string;
  try {
    const { data } = await installationOctokit(installationId).repos.get({
      owner,
      repo,
    });
    defaultBranch = data.default_branch;
  } catch {
    return Response.json({ error: 'Repoon ei ole pääsyä.' }, { status: 403 });
  }

  const db = adminDb();
  const existing = await db
    .collection('projects')
    .where('repoFullName', '==', repoFullName)
    .limit(1)
    .get();
  if (!existing.empty) return Response.json({ id: existing.docs[0].id });

  const project: Omit<Project, 'id'> = {
    name: parsed.data.name ?? repo,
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
  return Response.json({ id: ref.id });
}
