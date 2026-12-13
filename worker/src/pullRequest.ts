import { errorMessage } from '../../shared/errors.ts';
import { splitRepo } from '../../shared/github.ts';
import {
  appendTestGateNote,
  preserveTestGateNote,
} from '../../shared/testGate.ts';
import { repoOctokit } from './githubAccess.ts';
import {
  isPullFollowUp,
  type Project,
  type Run,
  type Ticket,
} from '../../shared/types.ts';
import { APP_URL } from './config.ts';
import type { EventLog } from './events.ts';

type Octokit = Awaited<ReturnType<typeof repoOctokit>>;
export interface PullRef {
  number: number;
  html_url: string;
}

/** The open PR for this branch: the number stored on the ticket, or a search by head. */
async function openPull(
  octokit: Octokit,
  owner: string,
  repo: string,
  branch: string,
  known: number | null
): Promise<PullRef | null> {
  if (known) {
    const got = await octokit.pulls
      .get({ owner, repo, pull_number: known })
      .then(response => response.data)
      // The stored PR may have been deleted; fall back to the branch search.
      .catch(() => null);
    if (got?.state === 'open') {
      return { number: got.number, html_url: got.html_url };
    }
  }
  const { data } = await octokit.pulls.list({
    owner,
    repo,
    head: `${owner}:${branch}`,
    state: 'open',
    per_page: 20,
  });
  const found = data.find(pr => pr.head.ref === branch);
  if (found) return { number: found.number, html_url: found.html_url };
  // Branch names contain a slash, which the head filter sometimes drops.
  const searched = await octokit.search
    .issuesAndPullRequests({
      q: `repo:${owner}/${repo} is:pr is:open head:"${branch}"`,
    })
    .then(response => response.data.items)
    .catch(error => {
      console.warn('PR search failed', error);
      return [];
    });
  const hit = searched.find(item => item.pull_request);
  return hit ? { number: hit.number, html_url: hit.html_url } : null;
}

/**
 * Opens the ticket's PR, or reuses the open one and refreshes its
 * description. `persist` runs as soon as the PR is known, so a crash
 * cannot lose the link.
 */
export async function publishPullRequest(options: {
  project: Project;
  ticket: Ticket;
  branch: string;
  kind: Run['kind'];
  summary: string;
  /** Defaults to the ticket title; split chains use the parent title. */
  prTitle?: string;
  persist: (pull: PullRef) => Promise<unknown>;
}): Promise<PullRef> {
  const { project, ticket, branch } = options;
  const title = options.prTitle?.trim() || ticket.title;
  const { owner, repo } = splitRepo(project.repoFullName);
  const octokit = await repoOctokit();
  const body = `${options.summary || ticket.title}\n\n---\nKancode-tiketti: ${APP_URL}/?ticket=${ticket.id}`;

  let pull = await openPull(octokit, owner, repo, branch, ticket.prNumber);
  let created = false;
  if (!pull) {
    try {
      const { data: pr } = await octokit.pulls.create({
        owner,
        repo,
        head: branch,
        base: project.defaultBranch,
        title,
        body,
      });
      pull = { number: pr.number, html_url: pr.html_url };
      created = true;
    } catch (error) {
      // Created meanwhile (or the head filter missed it): look once more.
      pull = await openPull(octokit, owner, repo, branch, null);
      if (!pull) throw error;
    }
  }
  await options.persist(pull);
  // Follow-up runs keep the original description. A resumed run replaces
  // it, but a test-gate warning already on the PR stays.
  if (!created && !isPullFollowUp(options.kind)) {
    const { data } = await octokit.pulls.get({
      owner,
      repo,
      pull_number: pull.number,
    });
    await octokit.pulls.update({
      owner,
      repo,
      pull_number: pull.number,
      body: preserveTestGateNote(data.body ?? '', body),
    });
  }
  return pull;
}

/** Adds the test-gate reason to the PR description. Failure is logged. */
export async function noteTestGateOnPull(
  project: Project,
  pullNumber: number,
  note: string,
  log: EventLog
): Promise<void> {
  const { owner, repo } = splitRepo(project.repoFullName);
  await repoOctokit()
    .then(async octokit => {
      const { data } = await octokit.pulls.get({
        owner,
        repo,
        pull_number: pullNumber,
      });
      await octokit.pulls.update({
        owner,
        repo,
        pull_number: pullNumber,
        body: appendTestGateNote(data.body ?? '', note),
      });
    })
    .catch(error =>
      log.add(
        'error',
        `Testiportin merkintä PR:ään epäonnistui: ${errorMessage(error)}`
      )
    );
}

/** Answers on the PR's conversation. Failure is logged, not thrown. */
export async function postPullComment(
  project: Project,
  pullNumber: number,
  body: string,
  log: EventLog
): Promise<void> {
  const { owner, repo } = splitRepo(project.repoFullName);
  await repoOctokit()
    .then(octokit =>
      octokit.issues.createComment({
        owner,
        repo,
        issue_number: pullNumber,
        body,
      })
    )
    .catch(error =>
      log.add(
        'error',
        `Kommentin julkaisu PR:ään epäonnistui: ${errorMessage(error)}`
      )
    );
}

/** Posts the review as a PR comment review. Failure is logged, not thrown. */
export async function postReview(
  project: Project,
  pullNumber: number,
  reviewText: string,
  log: EventLog
): Promise<void> {
  const { owner, repo } = splitRepo(project.repoFullName);
  await repoOctokit()
    .then(octokit =>
      octokit.pulls.createReview({
        owner,
        repo,
        pull_number: pullNumber,
        event: 'COMMENT',
        body: reviewText,
      })
    )
    .catch(error =>
      log.add(
        'error',
        `Katselmoinnin julkaisu PR:ään epäonnistui: ${errorMessage(error)}`
      )
    );
}
