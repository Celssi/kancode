import { verify } from '@octokit/webhooks-methods';
import type { Firestore } from 'firebase-admin/firestore';
import { startDeploy, ticketsForMergeCommit } from '@shared/deploy';
import {
  addComment,
  checkDeploy,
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
import {
  ciTargets,
  deployTargets,
  feedbackEvent,
  isKancodeBranch,
  parsePayload,
  pushedBaseBranch,
  type CiTarget,
  type FeedbackEvent,
  type Payload,
} from '@/lib/server/webhookEvents';
import { claimDelivery, releaseDelivery } from '@/lib/server/webhookDeliveries';

/**
 * A PR closed on GitHub: merged → Done (and its deploy is watched),
 * closed in review → Backlog.
 */
async function onPullRequestClosed(
  db: Firestore,
  repo: string,
  pr: NonNullable<Payload['pull_request']>
) {
  // By PR number first: split parts share one branch, so the branch alone
  // could mark the next part done with the previous part's merge.
  const ticketId =
    (await ticketForPull(db, repo, pr.number)) ??
    (await ticketForBranch(db, repo, pr.head.ref));
  if (!ticketId) return;
  const ticket = await db.collection('tickets').doc(ticketId).get();
  const status = ticket.get('status') as string;
  // Also when Kancode merged it: startDeploy ignores a commit it knows.
  if (pr.merged && pr.merge_commit_sha) {
    await startDeploy(db, ticketId, pr.merge_commit_sha);
  }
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

/**
 * The ticket a CI result belongs to. By PR number first: split parts share
 * one branch, so the branch alone cannot tell them apart.
 */
async function ticketForTarget(
  db: Firestore,
  repo: string,
  target: CiTarget
): Promise<string | null> {
  const byPull = await Promise.all(
    (target.prNumbers ?? []).map(number => ticketForPull(db, repo, number))
  );
  return (
    byPull.find(id => id !== null) ??
    (await ticketForBranch(db, repo, target.branch))
  );
}

async function verifySignature(request: Request, body: string) {
  const secret = process.env.GITHUB_WEBHOOK_SECRET ?? '';
  const signature = request.headers.get('x-hub-signature-256') ?? '';
  if (!secret || !signature) return false;
  return verify(secret, body, signature).catch(() => false);
}

/** Finished checks on merge commits: the deploys of merged tickets. */
async function onDeployChecks(db: Firestore, repo: string, shas: string[]) {
  const ids = (
    await Promise.all(shas.map(sha => ticketsForMergeCommit(db, repo, sha)))
  ).flat();
  await Promise.all(
    ids.map(id =>
      checkDeploy(db, id).catch(error =>
        console.error(`Deploy check failed for ${id}`, error)
      )
    )
  );
}

/** GitHub App webhooks: CI results and PR state drive the ticket. */
export const POST = route({ auth: false }, async ({ request }) => {
  const body = await request.text();
  if (!(await verifySignature(request, body))) {
    return new Response('Bad signature', { status: 401 });
  }
  const payload = parsePayload(body);
  if (!payload) return new Response('ignored');
  const repo = payload.repository?.full_name;
  if (!repo) return new Response('ok');
  const event = request.headers.get('x-github-event');
  const db = adminDb();
  // GitHub always sends one. The signature does not cover headers, so a
  // replayed body without it would skip the dedupe below.
  const deliveryId = request.headers.get('x-github-delivery');
  if (!deliveryId) return new Response('Missing delivery', { status: 400 });
  if (!(await claimDelivery(db, deliveryId))) {
    return new Response('duplicate');
  }
  try {
    return await handleEvent(db, repo, event, payload);
  } catch (error) {
    await releaseDelivery(db, deliveryId).catch(() => {});
    throw error;
  }
});

async function handleEvent(
  db: Firestore,
  repo: string,
  event: string | null,
  payload: Payload
): Promise<Response> {
  const feedback = feedbackEvent(event, payload);
  if (feedback) {
    await onReviewFeedback(db, repo, feedback);
    await dispatch();
    return new Response('ok');
  }

  if (event === 'push') {
    // Kancode's own branches are not anyone's base branch.
    const branch = pushedBaseBranch(event, payload);
    if (branch) {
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
      // A merge may have unblocked waiting tickets.
      await dispatch();
    }
    return new Response('ok');
  }

  // A failing deploy lookup must not stop the CI evaluation below.
  await onDeployChecks(db, repo, deployTargets(event, payload)).catch(error =>
    console.error('Deploy lookup failed', error)
  );

  for (const target of ciTargets(event, payload)) {
    if (!isKancodeBranch(target.branch)) continue;
    // One ticket at a time: an evaluation can merge a PR or start a fix
    // run, and two of them must not race on the same ticket.
    // react-doctor-disable-next-line react-doctor/async-await-in-loop
    const ticketId = await ticketForTarget(db, repo, target);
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
}
