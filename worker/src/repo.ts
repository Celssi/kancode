import { mkdir, rm, writeFile } from 'node:fs/promises';
import { errorMessage } from '../../shared/errors.ts';
import type { Ticket } from '../../shared/types.ts';
import type { EventLog } from './events.ts';
import { must, sh } from './shell.ts';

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
    await this.git(`push "${this.authedUrl}" "HEAD:refs/heads/${this.branch}"`);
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
