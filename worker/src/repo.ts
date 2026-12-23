import { mkdir, readFile, rm, writeFile, access } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { referenceDir } from '../../shared/referenceRepos.ts';
import { errorMessage } from '../../shared/errors.ts';
import type { Project, Ticket } from '../../shared/types.ts';
import type { EventLog } from './events.ts';
import { conflictContext } from './prompt.ts';
import { must, sh } from './shell.ts';

function shellQuote(value: string): string {
  return `'${value.replaceAll("'", "'\\''")}'`;
}

function exists(file: string): Promise<boolean> {
  return access(file).then(
    () => true,
    () => false
  );
}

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
 * A shallow, read-only clone of another connected repo. The token is used
 * for the clone and then removed from the remote URL. Throws on failure;
 * the caller decides whether the run can continue without this repo.
 */
export async function cloneReference(options: {
  root: string;
  repoFullName: string;
  token: string;
  /** Update an earlier clone in place instead of cloning again. */
  reuse?: boolean;
}): Promise<string> {
  const dir = referenceDir(options.root, options.repoFullName);
  const authed = `https://x-access-token:${options.token}@github.com/${options.repoFullName}.git`;
  if (options.reuse && (await exists(`${dir}/.git`))) {
    const basic = Buffer.from(`x-access-token:${options.token}`).toString(
      'base64'
    );
    const auth = `-c "http.https://github.com/.extraheader=AUTHORIZATION: basic ${basic}"`;
    const secret = [options.token, basic];
    try {
      await must(`git ${auth} fetch -q --depth 1 origin HEAD`, {
        cwd: dir,
        secret,
      });
      await must(`git ${auth} reset -q --hard FETCH_HEAD`, {
        cwd: dir,
        secret,
      });
      await must('git clean -fdq', { cwd: dir });
      return dir;
    } catch {
      // Fall through to a fresh clone.
    }
  }
  await mkdir(options.root, { recursive: true });
  await rm(dir, { recursive: true, force: true });
  await must(`git clone --depth 1 --filter=blob:none "${authed}" "${dir}"`, {
    secret: options.token,
  });
  await must(
    `git remote set-url origin "https://github.com/${options.repoFullName}.git"`,
    { cwd: dir, secret: options.token }
  );
  return dir;
}

/** Gives a valid GitHub token; called before every authenticated git call. */
export type TokenSource = () => Promise<string>;

/**
 * The ticket's clone of the repository. The agent works without the token;
 * Kancode fetches and pushes with it explicitly. Tokens expire in an hour
 * and a run can take longer, so each authenticated call asks for a current one.
 */
export class RepoSession {
  readonly dir: string;
  readonly branch: string;
  private token = '';
  private readonly tokenSource: TokenSource;
  private readonly repoFullName: string;
  private readonly log: EventLog;

  private constructor(options: {
    dir: string;
    branch: string;
    token: TokenSource;
    repoFullName: string;
    log: EventLog;
  }) {
    this.dir = options.dir;
    this.branch = options.branch;
    this.tokenSource = options.token;
    this.repoFullName = options.repoFullName;
    this.log = options.log;
  }

  private async renewToken(): Promise<void> {
    this.token = await this.tokenSource();
  }

  private get authedUrl(): string {
    return `https://x-access-token:${this.token}@github.com/${this.repoFullName}.git`;
  }

  /**
   * Clones the repository and checks out the ticket branch (new or existing).
   * With `reuse`, an earlier checkout in `dir` is fetched and reset instead,
   * keeping ignored files such as node_modules; any failure falls back to a
   * fresh clone.
   */
  static async clone(options: {
    dir: string;
    branch: string;
    token: TokenSource;
    repoFullName: string;
    log: EventLog;
    reuse?: { baseBranch: string };
  }): Promise<RepoSession> {
    const repo = new RepoSession(options);
    await repo.renewToken();
    if (options.reuse && (await exists(`${repo.dir}/.git`))) {
      try {
        await repo.refresh(options.reuse.baseBranch);
        options.log.add('status', 'Käytetään aiempaa checkoutia');
        return repo;
      } catch (error) {
        options.log.add(
          'status',
          `Checkoutin päivitys epäonnistui, kloonataan alusta: ${errorMessage(error).slice(0, 300)}`
        );
      }
    }
    await rm(repo.dir, { recursive: true, force: true });
    await mkdir(repo.dir, { recursive: true });
    await must(
      `git clone --filter=blob:none "${repo.authedUrl}" "${repo.dir}"`,
      {
        secret: repo.token,
      }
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
      // Checkout may lazy-fetch blobs; repo-level extraheader applies to subprocesses too.
      await repo.withGitHubAuth(async () => {
        await repo.git(`remote set-url origin "${repo.authedUrl}"`);
        await repo.git(`fetch -q origin "${repo.branch}:${repo.branch}"`);
        await repo.git(`checkout "${repo.branch}"`);
      });
      options.log.add('status', `Jatketaan haaraa ${repo.branch}`);
    } else {
      await repo.git(`checkout -b "${repo.branch}"`);
    }
    await repo.git(
      `remote set-url origin https://github.com/${options.repoFullName}.git`
    );
    return repo;
  }

  /**
   * Brings a kept checkout to the state a fresh clone would have: latest
   * remote refs, no local changes, the ticket branch checked out from the
   * remote (or from the base branch when it is new). Ignored files stay.
   */
  private async refresh(baseBranch: string): Promise<void> {
    // A crashed run may have left a token header or a merge behind.
    await sh('git config --unset-all http.https://github.com/.extraheader', {
      cwd: this.dir,
    });
    await sh('git merge --abort', { cwd: this.dir });
    await this.git('reset -q --hard');
    await this.git('clean -fdq');
    await this.git(
      `remote set-url origin https://github.com/${this.repoFullName}.git`
    );
    await this.gitAuthed('fetch -q --prune origin');
    const remoteBranch = await sh(
      `git rev-parse --verify -q "refs/remotes/origin/${this.branch}"`,
      { cwd: this.dir }
    );
    const start = remoteBranch.code === 0 ? this.branch : baseBranch;
    // Checkout may lazy-fetch blobs from the promisor remote.
    await this.withGitHubAuth(async () => {
      await this.git(`checkout -q -B "${this.branch}" "origin/${start}"`);
    });
    if (remoteBranch.code === 0) {
      this.log.add('status', `Jatketaan haaraa ${this.branch}`);
    }
  }

  git(args: string): Promise<string> {
    return must(`git ${args}`, {
      cwd: this.dir,
      secret: this.token,
      login: false,
    });
  }

  async gitAuthed(args: string): Promise<string> {
    await this.renewToken();
    return must(`git ${this.authArgs} ${args}`, {
      cwd: this.dir,
      secret: [this.token, this.basicAuth],
      login: false,
    });
  }

  private async withGitHubAuth(run: () => Promise<void>): Promise<void> {
    await this.renewToken();
    const header = `AUTHORIZATION: basic ${this.basicAuth}`;
    await this.git(`config http.https://github.com/.extraheader "${header}"`);
    try {
      await run();
    } finally {
      await sh('git config --unset http.https://github.com/.extraheader', {
        cwd: this.dir,
      });
    }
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
    await this.renewToken();
    await must(`git ${this.authArgs} fetch -q origin "${baseBranch}"`, {
      cwd: this.dir,
      secret: this.basicAuth,
    });
    return mergeRef(this.dir, `origin/${baseBranch}`, this.authArgs);
  }

  /** Whether a merge is waiting for its conflicts to be resolved. */
  async mergeInProgress(): Promise<boolean> {
    return exists(`${this.dir}/.git/MERGE_HEAD`);
  }

  async headSha(): Promise<string> {
    return (await this.git('rev-parse HEAD')).trim();
  }

  /**
   * The run's diff against the commit it started from. `git diff` exits 1
   * when there are changes, and the runner's command capture keeps only the
   * last 20k characters, so both outputs are written to files.
   */
  async diffSince(sha: string): Promise<{ nameStatus: string; patch: string }> {
    if (!/^[0-9a-f]{7,64}$/i.test(sha)) {
      throw new Error('Virheellinen lähtöcommit.');
    }
    const stamp = `${process.pid}-${sha.slice(0, 12)}`;
    const nameFile = join(tmpdir(), `kancode-names-${stamp}`);
    const patchFile = join(tmpdir(), `kancode-patch-${stamp}`);
    try {
      const names = await sh(
        `git -c core.quotepath=false diff -z --name-status --find-renames ${sha} HEAD > ${shellQuote(nameFile)}`,
        { cwd: this.dir, login: false }
      );
      if (names.code > 1) {
        throw new Error(
          `git diff --name-status epäonnistui:\n${names.output.slice(-500)}`
        );
      }
      const patch = await sh(
        `git -c core.quotepath=false diff -U0 --no-color --find-renames ${sha} HEAD > ${shellQuote(patchFile)}`,
        { cwd: this.dir, login: false }
      );
      if (patch.code > 1) {
        throw new Error(`git diff epäonnistui:\n${patch.output.slice(-500)}`);
      }
      const [nameStatus, patchText] = await Promise.all([
        readFile(nameFile, 'utf8'),
        readFile(patchFile, 'utf8'),
      ]);
      return { nameStatus, patch: patchText };
    } finally {
      await Promise.all([
        rm(nameFile, { force: true }),
        rm(patchFile, { force: true }),
      ]);
    }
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
    await this.renewToken();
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

/** Merges the base branch for a conflict fix; returns the agent's context. */
export async function mergeBaseBranch(
  repo: RepoSession,
  project: Project,
  log: EventLog
): Promise<string> {
  await log.phase('setup', `Yhdistetään ${project.defaultBranch}`);
  const conflicts = await repo.mergeBase(project.defaultBranch);
  log.add(
    'status',
    conflicts.length
      ? `Konflikteja ${conflicts.length} tiedostossa`
      : 'Yhdistäminen onnistui ilman konflikteja'
  );
  return conflictContext(conflicts);
}
