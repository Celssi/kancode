import { access, mkdir, rm, writeFile } from 'node:fs/promises';
import { errorMessage } from '../../shared/errors.ts';
import {
  isValidRepoName,
  referenceDirName,
} from '../../shared/referenceRepos.ts';
import type { Ticket } from '../../shared/types.ts';
import type { EventLog } from './events.ts';
import { must, sh } from './shell.ts';

/**
 * Merges `ref` into the checked-out branch. A clean merge is committed;
 * with conflicts the merge is left in progress, with conflict markers in
 * the files it returns.
 */
export async function mergeRef(
  dir: string,
  ref: string,
  gitArgs = ''
): Promise<string[]> {
  const merge = await sh(`git ${gitArgs} merge --no-edit "${ref}"`, {
    cwd: dir,
  });
  if (merge.code === 0) return [];
  const unmerged = await must('git diff --name-only --diff-filter=U', {
    cwd: dir,
  });
  const conflicts = unmerged.split('\n').filter(Boolean);
  if (conflicts.length === 0) {
    throw new Error(`Päähaaran yhdistäminen epäonnistui:\n${merge.output}`);
  }
  return conflicts;
}

/**
 * A shallow, read-only copy of a reference repo under `parentDir`, for the
 * agent to read. The token is used for the clone only: the remote is reset
 * to the plain URL, so nothing in the copy holds it. Returns the path.
 * `url` is for tests; by default the repo comes from GitHub.
 */
export async function cloneReference(options: {
  parentDir: string;
  repoFullName: string;
  token: string;
  url?: string;
}): Promise<string> {
  const { repoFullName, token } = options;
  // The name goes into a shell command: only owner/repo characters pass.
  if (!isValidRepoName(repoFullName)) {
    throw new Error(`Virheellinen repon nimi: ${repoFullName}`);
  }
  const dir = `${options.parentDir}/${referenceDirName(repoFullName)}`;
  await rm(dir, { recursive: true, force: true });
  await mkdir(options.parentDir, { recursive: true });
  const url =
    options.url ??
    `https://x-access-token:${token}@github.com/${repoFullName}.git`;
  await must(
    `git clone -q --depth 1 --filter=blob:none --no-tags "${url}" "${dir}"`,
    { secret: token }
  );
  await must(
    `git remote set-url origin "https://github.com/${repoFullName}.git"`,
    { cwd: dir, secret: token }
  );
  return dir;
}

/**
 * The ticket's clone of the repository. The agent works without the token;
 * Kancode fetches and pushes with it explicitly.
 */
export class RepoSession {
  readonly dir: string;
  readonly branch: string;
  private readonly token: string;
  private readonly authedUrl: string;
  private readonly log: EventLog;

  private constructor(options: {
    dir: string;
    branch: string;
    token: string;
    repoFullName: string;
    log: EventLog;
  }) {
    this.dir = options.dir;
    this.branch = options.branch;
    this.token = options.token;
    this.authedUrl = `https://x-access-token:${options.token}@github.com/${options.repoFullName}.git`;
    this.log = options.log;
  }

  /** Clones the repository and checks out the ticket branch (new or existing). */
  static async clone(options: {
    dir: string;
    branch: string;
    token: string;
    repoFullName: string;
    log: EventLog;
  }): Promise<RepoSession> {
    const repo = new RepoSession(options);
    await rm(repo.dir, { recursive: true, force: true });
    await mkdir(repo.dir, { recursive: true });
    await must(
      `git clone --filter=blob:none "${repo.authedUrl}" "${repo.dir}"`,
      {
        secret: repo.token,
      }
    );
    await repo.git(
      `remote set-url origin https://github.com/${options.repoFullName}.git`
    );
    await repo.git(`config user.name "Kancode Agent"`);
    await repo.git(
      `config user.email "kancode-agent@users.noreply.github.com"`
    );
    const remoteBranch = await sh(
      `git ls-remote --exit-code --heads "${repo.authedUrl}" "${repo.branch}"`,
      { cwd: repo.dir }
    );
    if (remoteBranch.code === 0) {
      await repo.git(
        `fetch "${repo.authedUrl}" "${repo.branch}:${repo.branch}"`
      );
      await repo.git(`checkout "${repo.branch}"`);
      options.log.add('status', `Jatketaan haaraa ${repo.branch}`);
    } else {
      await repo.git(`checkout -b "${repo.branch}"`);
    }
    return repo;
  }

  git(args: string): Promise<string> {
    return must(`git ${args}`, { cwd: this.dir, secret: this.token });
  }

  /**
   * Git options that send the token to GitHub. Origin has no credentials, so
   * every fetch needs this header, including the blobs a partial clone pulls
   * in lazily while merging or pushing.
   */
  private get basicAuth(): string {
    return Buffer.from(`x-access-token:${this.token}`).toString('base64');
  }

  private get authArgs(): string {
    return `-c "http.https://github.com/.extraheader=AUTHORIZATION: basic ${this.basicAuth}"`;
  }

  /**
   * Merges the latest base branch into the ticket branch. Returns the files
   * left in conflict (empty when the merge was clean and committed).
   */
  async mergeBase(baseBranch: string): Promise<string[]> {
    await must(`git ${this.authArgs} fetch -q origin "${baseBranch}"`, {
      cwd: this.dir,
      secret: this.basicAuth,
    });
    return mergeRef(this.dir, `origin/${baseBranch}`, this.authArgs);
  }

  /** Whether a merge is waiting for its conflicts to be resolved. */
  async mergeInProgress(): Promise<boolean> {
    return access(`${this.dir}/.git/MERGE_HEAD`).then(
      () => true,
      () => false
    );
  }

  async headSha(): Promise<string> {
    return (await this.git('rev-parse HEAD')).trim();
  }

  /** Commits every change. Returns false when there was nothing to commit. */
  async commitAll(message: string): Promise<boolean> {
    await this.git('add -A');
    const staged = await sh('git diff --cached --quiet', { cwd: this.dir });
    if (staged.code === 0) return false;
    const file = `${this.dir}/../.kancode-commit-msg`;
    await writeFile(file, message);
    await this.git(`commit -q -F "${file}"`);
    return true;
  }

  async push(): Promise<void> {
    // Push to origin, not the token URL. A blobless clone is missing blobs
    // the pack wants, and git fetches them from the promisor remote (origin)
    // mid-push. The header authenticates that fetch; the token URL does not,
    // and without it git prompts for a username and the push fails.
    await must(
      `git ${this.authArgs} push origin "HEAD:refs/heads/${this.branch}"`,
      { cwd: this.dir, secret: [this.token, this.basicAuth] }
    );
  }

  /** Drops anything left in the working tree (e.g. by the read-only reviewer). */
  async discardChanges(): Promise<void> {
    await this.git('reset -q --hard HEAD');
    await this.git('clean -fdq');
  }

  /** Commits on the branch that are not on the base branch yet. */
  async commitsAhead(baseBranch: string): Promise<number> {
    const count = Number(
      (await this.git(`rev-list --count "origin/${baseBranch}"..HEAD`)).trim()
    );
    return Number.isFinite(count) ? count : 0;
  }

  /**
   * Commits and pushes unfinished work so the next run can continue it.
   * Never throws: a failed save is logged, the run's own error matters more.
   */
  async saveWip(ticket: Ticket, why: string): Promise<void> {
    try {
      // Never push conflict markers: drop the unfinished merge instead.
      if (await this.mergeInProgress()) {
        await this.git('merge --abort');
        this.log.add('status', 'Keskeneräinen yhdistäminen peruttiin');
        return;
      }
      const committed = await this.commitAll(
        `WIP: ${ticket.title}\n\nKancode ticket ${ticket.id}\n\n${why}`.slice(
          0,
          2000
        )
      );
      if (!committed) return;
      await this.push();
      this.log.add('status', 'Keskeneräinen työ tallennettu haaraan');
    } catch (error) {
      this.log.add(
        'error',
        `Keskeneräisen työn tallennus epäonnistui: ${errorMessage(error).slice(0, 500)}`
      );
    }
  }
}
