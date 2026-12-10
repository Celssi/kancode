import { z } from 'zod';

/*
 * Reading GitHub webhook payloads: which events Kancode acts on and what
 * they say. Pure, so it is tested without GitHub.
 */

/** The PRs a check belongs to (only PRs inside the same repository). */
const PullRefs = z.array(z.object({ number: z.number() })).optional();

/** The fields Kancode reads from GitHub's webhook payloads. */
export const Payload = z.object({
  action: z.string().optional(),
  repository: z.object({ full_name: z.string() }).optional(),
  check_suite: z
    .object({
      head_branch: z.string().nullable(),
      head_sha: z.string(),
      pull_requests: PullRefs,
    })
    .optional(),
  check_run: z
    .object({
      head_sha: z.string(),
      check_suite: z.object({ head_branch: z.string().nullable() }).optional(),
      pull_requests: PullRefs,
    })
    .optional(),
  branches: z.array(z.object({ name: z.string() })).optional(),
  sha: z.string().optional(),
  state: z.string().optional(),
  pull_request: z
    .object({
      number: z.number(),
      merged: z.boolean().nullable().optional(),
      merge_commit_sha: z.string().nullable().optional(),
      head: z.object({ ref: z.string() }),
    })
    .optional(),
  review: z
    .object({
      id: z.number(),
      state: z.string(),
      body: z.string().nullable(),
      author_association: z.string().optional(),
    })
    .optional(),
  issue: z
    .object({ number: z.number(), pull_request: z.unknown().optional() })
    .optional(),
  comment: z
    .object({ body: z.string(), author_association: z.string().optional() })
    .optional(),
  sender: z.object({ login: z.string(), type: z.string() }).optional(),
  /** `push`: the updated ref, e.g. refs/heads/main. */
  ref: z.string().optional(),
});
export type Payload = z.infer<typeof Payload>;

export interface CiTarget {
  branch: string;
  sha?: string;
  /** The PRs the check ran for, when GitHub names them. */
  prNumbers?: number[];
}

/** PR numbers of a check, or nothing when GitHub gave none. Pure. */
function withPulls(
  target: CiTarget,
  pulls: { number: number }[] | undefined
): CiTarget {
  return pulls?.length
    ? { ...target, prNumbers: pulls.map(pull => pull.number) }
    : target;
}

/** Branches whose CI result this event reports. */
export function ciTargets(event: string | null, payload: Payload): CiTarget[] {
  if (payload.action === 'completed') {
    if (event === 'check_suite' && payload.check_suite?.head_branch) {
      const suite = payload.check_suite;
      return [
        withPulls(
          { branch: suite.head_branch ?? '', sha: suite.head_sha },
          suite.pull_requests
        ),
      ];
    }
    const branch = payload.check_run?.check_suite?.head_branch;
    if (event === 'check_run' && branch) {
      return [
        withPulls(
          { branch, sha: payload.check_run?.head_sha },
          payload.check_run?.pull_requests
        ),
      ];
    }
  }
  if (event === 'status' && payload.state !== 'pending') {
    return (payload.branches ?? []).map(b => ({
      branch: b.name,
      sha: payload.sha,
    }));
  }
  return [];
}

/** A branch that is not one of Kancode's (or no branch given). */
function outside(branch: string | null | undefined): boolean {
  return !branch || !isKancodeBranch(branch);
}

/**
 * Commits outside Kancode's branches whose checks this event reports
 * finished: a merge commit's checks are its deploy. Pure.
 */
export function deployTargets(
  event: string | null,
  payload: Payload
): string[] {
  if (payload.action === 'completed') {
    const suite = payload.check_suite;
    if (event === 'check_suite' && suite && outside(suite.head_branch)) {
      return [suite.head_sha];
    }
    const run = payload.check_run;
    if (event === 'check_run' && run && outside(run.check_suite?.head_branch)) {
      return [run.head_sha];
    }
  }
  if (event === 'status' && payload.state !== 'pending' && payload.sha) {
    const branches = payload.branches ?? [];
    if (branches.length === 0 || branches.some(b => outside(b.name))) {
      return [payload.sha];
    }
  }
  return [];
}

/** Feedback a person left on a PR, from a review or a conversation comment. */
export interface FeedbackEvent {
  prNumber: number;
  author: string;
  body: string;
  /** Set for a submitted review, whose inline comments are read too. */
  reviewId: number | null;
}

/**
 * Who may instruct the agent through a PR. Feedback becomes a prompt for an
 * agent with write access, so on a public repo a stranger's comment must not
 * reach it.
 */
const TRUSTED_ASSOCIATIONS = new Set(['OWNER', 'MEMBER', 'COLLABORATOR']);

function trusted(association: string | undefined): boolean {
  return association !== undefined && TRUSTED_ASSOCIATIONS.has(association);
}

/** The feedback this event carries, or null when it is not for the agent. */
export function feedbackEvent(
  event: string | null,
  payload: Payload
): FeedbackEvent | null {
  // Bots include Kancode itself, which posts its own review on every PR.
  if (!payload.sender || payload.sender.type === 'Bot') return null;
  const author = payload.sender.login;
  if (
    event === 'pull_request_review' &&
    payload.action === 'submitted' &&
    payload.review &&
    payload.pull_request &&
    // An approval asks for nothing.
    payload.review.state !== 'approved' &&
    trusted(payload.review.author_association)
  ) {
    return {
      prNumber: payload.pull_request.number,
      author,
      body: payload.review.body ?? '',
      reviewId: payload.review.id,
    };
  }
  if (
    event === 'issue_comment' &&
    payload.action === 'created' &&
    payload.issue?.pull_request &&
    payload.comment &&
    trusted(payload.comment.author_association)
  ) {
    return {
      prNumber: payload.issue.number,
      author,
      body: payload.comment.body,
      reviewId: null,
    };
  }
  return null;
}

/** Branches Kancode's agent works on. Pure. */
export function isKancodeBranch(branch: string): boolean {
  return branch.startsWith('kancode/');
}

/**
 * The branch a `push` moved, when it may be someone's base branch (not one
 * of Kancode's own); null otherwise. Pure.
 */
export function pushedBaseBranch(
  event: string | null,
  payload: Payload
): string | null {
  if (event !== 'push' || !payload.ref?.startsWith('refs/heads/')) return null;
  const branch = payload.ref.slice('refs/heads/'.length);
  return isKancodeBranch(branch) ? null : branch;
}

/** The payload of a webhook body; null for bad JSON or an unknown shape. Pure. */
export function parsePayload(body: string): Payload | null {
  let json: unknown;
  try {
    json = JSON.parse(body);
  } catch {
    // Not JSON: nothing Kancode can act on.
    return null;
  }
  const parsed = Payload.safeParse(json);
  return parsed.success ? parsed.data : null;
}
