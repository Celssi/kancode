import path from 'node:path';

/** Connected repos one ticket may point the agent at. */
export const MAX_REFERENCE_REPOS = 3;

/** `owner/repo`, safe to interpolate into a shell command. */
export const REPO_FULL_NAME = /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/;

export function isValidRepoName(name: string): boolean {
  if (!REPO_FULL_NAME.test(name)) return false;
  const [owner, repo] = name.split('/');
  return owner !== '.' && owner !== '..' && repo !== '.' && repo !== '..';
}

/** A checkout the agent may read but must not change. */
export interface ReferenceCheckout {
  repoFullName: string;
  dir: string;
}

export interface ReferenceProject {
  id: string;
  name: string;
  repoFullName: string;
}

/**
 * `@owner/repo` and `@project` mentions. An email address is not a mention.
 * A trailing period is punctuation, not part of the name.
 */
export function parseRepoMentions(text: string): string[] {
  const found: string[] = [];
  const re = /(?:^|[^\w@./])@([A-Za-z0-9_.-]+(?:\/[A-Za-z0-9_.-]+)?)/g;
  for (const match of text.matchAll(re)) {
    const mention = match[1]?.replace(/\.+$/, '');
    if (mention) found.push(mention);
  }
  return found;
}

/**
 * The ticket's reference repos: the saved field plus mentions, kept only
 * when they are connected projects, never the ticket's own repo, unique,
 * and at most {@link MAX_REFERENCE_REPOS}.
 */
export function resolveReferenceRepos(
  ticket: {
    projectId: string;
    description: string;
    referenceRepos?: string[];
  },
  projects: readonly ReferenceProject[]
): string[] {
  const own = projects.find(project => project.id === ticket.projectId);
  const byRepo = new Map(
    projects
      .filter(project => isValidRepoName(project.repoFullName))
      .map(project => [
        project.repoFullName.toLowerCase(),
        project.repoFullName,
      ])
  );
  const byName = new Map<string, string>();
  for (const project of projects) {
    if (!isValidRepoName(project.repoFullName)) continue;
    const key = project.name.toLowerCase();
    if (!byName.has(key)) byName.set(key, project.repoFullName);
  }
  const resolved: string[] = [];
  const seen = new Set<string>();
  const candidates = [
    ...(ticket.referenceRepos ?? []),
    ...parseRepoMentions(ticket.description),
  ];
  for (const raw of candidates) {
    const repo = raw.includes('/')
      ? byRepo.get(raw.toLowerCase())
      : byName.get(raw.toLowerCase());
    if (!repo) continue;
    if (own && repo.toLowerCase() === own.repoFullName.toLowerCase()) continue;
    const key = repo.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    resolved.push(repo);
    if (resolved.length >= MAX_REFERENCE_REPOS) break;
  }
  return resolved;
}

/** Repos the user picked, limited to other connected projects. */
export function keptReferenceRepos(
  selected: readonly string[],
  projects: readonly Pick<ReferenceProject, 'id' | 'repoFullName'>[],
  currentProjectId: string
): string[] {
  const allowed = new Set(
    projects
      .filter(
        project =>
          project.id !== currentProjectId &&
          isValidRepoName(project.repoFullName)
      )
      .map(project => project.repoFullName)
  );
  const kept: string[] = [];
  const seen = new Set<string>();
  for (const repo of selected) {
    if (!allowed.has(repo) || seen.has(repo)) continue;
    seen.add(repo);
    kept.push(repo);
    if (kept.length >= MAX_REFERENCE_REPOS) break;
  }
  return kept;
}

/** Directory for one reference clone. Stays inside `root`. */
export function referenceDir(root: string, repoFullName: string): string {
  if (!isValidRepoName(repoFullName)) {
    throw new Error(`Bad repository name: ${repoFullName}`);
  }
  const dir = path.join(root, repoFullName.replaceAll('/', '__'));
  const relative = path.relative(root, dir);
  if (relative.startsWith('..') || path.isAbsolute(relative)) {
    throw new Error(`Bad repository name: ${repoFullName}`);
  }
  return dir;
}

/** Prompt text for the reference checkouts. Null when there are none. */
export function referenceNote(
  references: readonly ReferenceCheckout[]
): string | null {
  if (references.length === 0) return null;
  const lines = references.map(
    ref => `- ${ref.repoFullName} at \`${ref.dir}\``
  );
  return `Reference repositories are checked out read-only so you can follow their patterns. Do not edit them. Make every change only in the main repository:\n${lines.join('\n')}`;
}
