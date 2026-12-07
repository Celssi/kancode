/**
 * Reference repositories: other connected repos the agent may read for
 * examples while it changes the ticket's own repo. Pure.
 */

/** At most this many repos are cloned for one run. */
export const MAX_REFERENCE_REPOS = 3;

/**
 * "owner/repo" with GitHub's characters only. The name ends up in a shell
 * command and a directory name, so nothing else gets through.
 */
export const REPO_NAME_PATTERN = /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/;

export function isValidRepoName(name: string): boolean {
  return (
    REPO_NAME_PATTERN.test(name) &&
    !name.split('/').some(part => part === '.' || part === '..')
  );
}

/** The ticket's own list, cleaned for saving: valid, unique, capped. */
export function normalizeReferenceRepos(names: readonly string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of names) {
    const name = raw.trim();
    const key = name.toLowerCase();
    if (!isValidRepoName(name) || seen.has(key)) continue;
    seen.add(key);
    out.push(name);
  }
  return out.slice(0, MAX_REFERENCE_REPOS);
}

const MENTION = /(?<![\w@./-])@([A-Za-z0-9_.-]+(?:\/[A-Za-z0-9_.-]+)?)/g;

/**
 * `@owner/repo` and `@name` mentions in a description, in order, without
 * duplicates. Code blocks and inline code are skipped (`@types/node` is a
 * package, not a reference).
 */
export function parseRepoMentions(text: string): string[] {
  const prose = text
    .replace(/```[\s\S]*?(```|$)/g, ' ')
    .replace(/`[^`\n]*`/g, ' ');
  const found = new Set<string>();
  for (const match of prose.matchAll(MENTION)) {
    // A sentence may end right after the mention: "@acme/web."
    const name = (match[1] ?? '').replace(/\.+$/, '');
    if (name) found.add(name);
  }
  return [...found];
}

interface RepoProject {
  name: string;
  repoFullName: string;
}

/** The project a mention or a saved name points to, if any. */
function findProject<P extends RepoProject>(
  ref: string,
  projects: readonly P[]
): P | undefined {
  const key = ref.toLowerCase();
  if (key.includes('/')) {
    return projects.find(p => p.repoFullName.toLowerCase() === key);
  }
  return (
    projects.find(p => p.name.toLowerCase() === key) ??
    projects.find(p => p.repoFullName.split('/')[1]?.toLowerCase() === key)
  );
}

/**
 * The ticket's reference repos: its own list, then the description's
 * mentions. Only connected projects count (Kancode has no access to other
 * repos), the ticket's own repo is left out, and at most
 * MAX_REFERENCE_REPOS are returned.
 */
export function resolveReferenceRepos<P extends RepoProject>(
  ticket: { referenceRepos?: readonly string[]; description: string },
  mainRepo: string,
  projects: readonly P[]
): P[] {
  const refs = [
    ...(ticket.referenceRepos ?? []),
    ...parseRepoMentions(ticket.description),
  ];
  const out: P[] = [];
  // The main repo is never a reference of itself.
  const seen = new Set([mainRepo.toLowerCase()]);
  for (const ref of refs) {
    const project = findProject(ref, projects);
    if (!project || !isValidRepoName(project.repoFullName)) continue;
    const name = project.repoFullName.toLowerCase();
    if (seen.has(name)) continue;
    seen.add(name);
    out.push(project);
    if (out.length === MAX_REFERENCE_REPOS) break;
  }
  return out;
}

/** The directory name of a reference clone: "owner__repo". */
export function referenceDirName(repoFullName: string): string {
  if (!isValidRepoName(repoFullName)) {
    throw new Error(`Virheellinen repon nimi: ${repoFullName}`);
  }
  return repoFullName.replace('/', '__');
}
