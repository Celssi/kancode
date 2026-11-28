import { verify } from '@octokit/webhooks-methods';
import { z } from 'zod';
import type { Firestore } from 'firebase-admin/firestore';
import {
  addComment,
  checkReviewConflicts,
  enqueueRun,
  evaluateTicketCi,
  loadTicket,
  ticketForBranch,
  ticketForPull,
  transitionTicket,
} from '@shared/flow';
import { installationOctokit, splitRepo } from '@shared/github';
import {
  formatReviewFeedback,
  hasFeedback,
  reviewComments,
  type ReviewFeedback,
} from '@shared/reviewFeedback';
import { adminDb } from '@/lib/server/admin';
import { route } from '@/lib/server/route';
import { dispatch } from '@/lib/server/runs';

/** The fields Kancode reads from GitHub's webhook payloads. */
const Payload = z.object({
  action: z.string().optional(),
  repository: z.object({ full_name: z.string() }).optional(),
  check_suite: z
    .object({ head_branch: z.string().nullable(), head_sha: z.string() })
    .optional(),
  check_run: z
    .object({
      head_sha: z.string(),
      check_suite: z.object({ head_branch: z.string().nullable() }).optional(),
    })
    .optional(),
  branches: z.array(z.object({ name: z.string() })).optional(),
  sha: z.string().optional(),
  state: z.string().optional(),
  pull_request: z
    .object({
      number: z.number(),
      merged: z.boolean().nullable().optional(),
      head: z.object({ ref: z.string() }),
    })
    .optional(),
  review: z
    .object({ id: z.number(), state: z.string(), body: z.string().nullable() })
    .optional(),
  issue: z
    .object({ number: z.number(), pull_request: z.unknown().optional() })
    .optional(),
  comment: z.object({ body: z.string() }).optional(),
  sender: z.object({ login: z.string(), type: z.string() }).optional(),
  /** `push`: the updated ref, e.g. refs/heads/main. */
  ref: z.string().optional(),
});
type Payload = z.infer<typeof Payload>;

interface CiTarget {
  branch: string;
  sha?: string;
}

/** Branches whose CI result this event reports. */
function ciTargets(event: string | null, payload: Payload): CiTarget[] {
  if (payload.action === 'completed') {
    if (event === 'check_suite' && payload.check_suite?.head_branch) {
      const suite = payload.check_suite;
      return [{ branch: suite.head_branch ?? '', sha: suite.head_sha }];
    }
    const branch = payload.check_run?.check_suite?.head_branch;
    if (event === 'check_run' && branch) {
      return [{ branch, sha: payload.check_run?.head_sha }];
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

/** A PR closed on GitHub: merged → Done, closed in review → Backlog. */
async function onPullRequestClosed(
  db: Firestore,
  repo: string,
  pr: NonNullable<Payload['pull_request']>
) {
  const ticketId = await ticketForBranch(db, repo, pr.head.ref);
  if (!ticketId) return;
  const ticket = await db.collection('tickets').doc(ticketId).get();
  const status = ticket.get('status') as string;
  if (pr.merged && status !== 'done') {
    await transitionTicket(
      db,
      ticketId,
      { status: 'done' },
      `PR #${pr.number} mergetty GitHubissa.`
    );
  } else if (!pr.merged && status === 'review') {
    await transitionTicket(
      db,
      ticketId,
      { status: 'backlog' },
      `PR #${pr.number} suljettiin ilman mergeä.`
    );
  }
}

/** Feedback a person left on a PR, from a review or a conversation comment. */
interface FeedbackEvent {
  prNumber: number;
  author: string;
  body: string;
  /** Set for a submitted review, whose inline comments are read too. */
  reviewId: number | null;
}

/** The feedback this event carries, or null when it is not for the agent. */
function feedbackEvent(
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
    payload.review.state !== 'approved'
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
    payload.comment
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

/**
 * A person commented on a ticket's PR in review: the agent addresses it in
 * an `address_review` run, which does not use up the CI fix attempts.
 */
async function onReviewFeedback(
  db: Firestore,
  repoFullName: string,
  event: FeedbackEvent
) {
  const ticketId = await ticketForPull(db, repoFullName, event.prNumber);
  const loaded = ticketId ? await loadTicket(db, ticketId) : null;
  if (!loaded || loaded.ticket.status !== 'review') return;
  const { ticket, project } = loaded;

  const { owner, repo } = splitRepo(project.repoFullName);
  const feedback: ReviewFeedback = {
    author: event.author,
    body: event.body,
    comments:
      event.reviewId === null
        ? []
        : await reviewComments(
            installationOctokit(project.installationId),
            owner,
            repo,
            event.prNumber,
            event.reviewId
          ),
  };
  if (!hasFeedback(feedback)) return;

  const runId = await enqueueRun(db, ticket.id, 'address_review', {
    context: formatReviewFeedback(feedback),
    countsAttempt: false,
  });
  await addComment(
    db,
    ticket.id,
    'system',
    runId
      ? `${event.author} kommentoi PR:ää – agentti käsittelee palautteen.`
      : `${event.author} kommentoi PR:ää ajon aikana. Käynnistä agentti uudelleen, jos palaute pitää käsitellä.`
  );
}

async function verifySignature(request: Request, body: string) {
  const secret = process.env.GITHUB_WEBHOOK_SECRET ?? '';
  const signature = request.headers.get('x-hub-signature-256') ?? '';
  if (!secret || !signature) return false;
  return verify(secret, body, signature).catch(() => false);
}

/** GitHub App webhooks: CI results and PR state drive the ticket. */
export const POST = route({ auth: false }, async ({ request }) => {
  const body = await request.text();
  if (!(await verifySignature(request, body))) {
    return new Response('Bad signature', { status: 401 });
  }
  const parsed = Payload.safeParse(JSON.parse(body));
  if (!parsed.success) return new Response('ignored');
  const payload = parsed.data;
  const repo = payload.repository?.full_name;
  if (!repo) return new Response('ok');
  const event = request.headers.get('x-github-event');
  const db = adminDb();

  const feedback = feedbackEvent(event, payload);
  if (feedback) {
    await onReviewFeedback(db, repo, feedback);
    await dispatch();
    return new Response('ok');
  }

  if (event === 'push' && payload.ref?.startsWith('refs/heads/')) {
    const branch = payload.ref.slice('refs/heads/'.length);
    // Kancode's own branches are not anyone's base branch.
    if (!branch.startsWith('kancode/')) {
      await checkReviewConflicts(db, repo, branch).catch(error =>
        console.error('Conflict check failed', error)
      );
      await dispatch();
    }
    return new Response('ok');
  }

  if (event === 'pull_request' && payload.action === 'closed') {
    if (payload.pull_request) {
      await onPullRequestClosed(db, repo, payload.pull_request);
    }
    return new Response('ok');
  }

  for (const target of ciTargets(event, payload)) {
    if (!target.branch.startsWith('kancode/')) continue;
    // One ticket at a time: an evaluation can merge a PR or start a fix
    // run, and two of them must not race on the same ticket.
    // react-doctor-disable-next-line react-doctor/async-await-in-loop
    const ticketId = await ticketForBranch(db, repo, target.branch);
    if (!ticketId) continue;
    try {
      await evaluateTicketCi(db, ticketId, {
        sha: target.sha,
        noCiGrace: true,
      });
    } catch (error) {
      // One failing ticket must not stop the others or the dispatch below.
      console.error('CI evaluation failed', error);
    }
  }
  await dispatch();
  return new Response('ok');
});
