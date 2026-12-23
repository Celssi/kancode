import { setTimeout as sleep } from 'node:timers/promises';
import type { DocumentReference, Firestore } from 'firebase-admin/firestore';
import { ciStateFor, failureReport, hasWorkflows } from './ci.ts';
import {
  ciActionComment,
  ciClaimRollback,
  closedPullTransition,
  decideCiAction,
  hasConflicts,
  type CiAction,
} from './ciDecision.ts';
import { startDeploy } from './deploy.ts';
import { enqueueRun } from './enqueue.ts';
import { docOf } from './firestore.ts';
import { installationOctokit, splitRepo } from './github.ts';
import { mergeTicket } from './merge.ts';
import { testGateHoldsMerge } from './testGate.ts';
import { pickEventTicket } from './ticketMatch.ts';
import { addComment, loadTicket } from './tickets.ts';
import { transitionTicket } from './transitions.ts';
import type { Project, Ticket } from './types.ts';

/**
 * Records the CI result on a ticket still in review. Returns false when
 * another webhook already recorded it, so each result is acted on once.
 */
function claimCiState(
  db: Firestore,
  ref: DocumentReference,
  state: 'success' | 'failure'
): Promise<boolean> {
  return db.runTransaction(async tx => {
    const fresh = await tx.get(ref);
    if (fresh.get('status') !== 'review') return false;
    if (fresh.get('ciState') === state) return false;
    tx.update(ref, { ciState: state, updatedAt: Date.now() });
    return true;
  });
}

/** Undoes `claimCiState` when acting on the result did not happen. */
function rollBackCiClaim(
  db: Firestore,
  ref: DocumentReference,
  claimed: 'success' | 'failure'
): Promise<void> {
  return db.runTransaction(async tx => {
    const fresh = await tx.get(ref);
    if (!ciClaimRollback(fresh.data() ?? {}, claimed)) return;
    tx.update(ref, { ciState: 'pending', updatedAt: Date.now() });
  });
}

/**
 * A ticket's PR was closed on GitHub: a merge starts watching its deploy
 * (startDeploy ignores a commit it knows, so Kancode's own merges are safe)
 * and the ticket moves per `closedPullTransition`. Used by the webhook and,
 * for a missed webhook, by the tick.
 */
export async function applyClosedPull(
  db: Firestore,
  ticketId: string,
  pr: {
    number: number;
    merged?: boolean | null;
    merge_commit_sha?: string | null;
  }
) {
  const ticket = await db.collection('tickets').doc(ticketId).get();
  if (!ticket.exists) return;
  if (pr.merged && pr.merge_commit_sha) {
    await startDeploy(db, ticketId, pr.merge_commit_sha);
  }
  const next = closedPullTransition(
    Boolean(pr.merged),
    ticket.data() ?? {},
    pr.number
  );
  if (next) await transitionTicket(db, ticketId, next.patch, next.comment);
}

/**
 * Reads a review ticket's PR and applies it if GitHub already closed it.
 * GitHub does not redeliver failed webhooks, so the tick asks.
 */
export async function reconcileClosedPull(db: Firestore, ticketId: string) {
  const loaded = await loadTicket(db, ticketId);
  if (!loaded) return;
  const { ticket, project } = loaded;
  if (ticket.status !== 'review' || !ticket.prNumber) return;
  const { owner, repo } = splitRepo(project.repoFullName);
  const { data: pr } = await installationOctokit(
    project.installationId
  ).pulls.get({ owner, repo, pull_number: ticket.prNumber });
  if (pr.state !== 'open') await applyClosedPull(db, ticketId, pr);
}

/**
 * Reads the PR's CI state and acts on it: merge when green (auto policy),
 * queue a fix run when red, or wait. `sha` limits the action to the PR's
 * current head commit so stale events are ignored.
 */
export async function evaluateTicketCi(
  db: Firestore,
  ticketId: string,
  options: { sha?: string; noCiGrace?: boolean } = {}
): Promise<void> {
  const loaded = await loadTicket(db, ticketId);
  if (!loaded) return;
  const { ticket, project } = loaded;
  if (ticket.status !== 'review' || !ticket.prNumber) return;

  const { owner, repo } = splitRepo(project.repoFullName);
  const octokit = installationOctokit(project.installationId);
  const { data: pr } = await octokit.pulls.get({
    owner,
    repo,
    pull_number: ticket.prNumber,
  });
  if (pr.state !== 'open') {
    await applyClosedPull(db, ticketId, pr);
    return;
  }
  if (options.sha && options.sha !== pr.head.sha) return;

  let { state } = await ciStateFor(octokit, owner, repo, pr.head.sha);
  if (
    state === 'none' &&
    !options.noCiGrace &&
    (await hasWorkflows(octokit, owner, repo, pr.head.sha))
  ) {
    // Workflows exist but have not registered their checks yet.
    state = 'pending';
  }

  const conflict = hasConflicts(pr);
  const action = decideCiAction({
    state,
    reviewBlocking: Boolean(ticket.review?.blocking),
    mergePolicy: project.mergePolicy,
    attempts: ticket.attempts ?? 0,
    conflict,
    testGateHold: testGateHoldsMerge(ticket.testGateHold),
  });
  const ticketRef = db.collection('tickets').doc(ticketId);
  if (action === 'resolve_conflicts') {
    // enqueueRun refuses a second run while one is queued or running.
    const runId = await enqueueRun(db, ticketId, 'resolve_conflicts');
    if (runId) {
      await addComment(
        db,
        ticketId,
        'system',
        `PR on konfliktissa ${project.defaultBranch}-haaran kanssa – agentti yhdistää päähaaran.`
      );
    }
    return;
  }
  if (conflict && action === 'give_up') {
    await transitionTicket(
      db,
      ticketId,
      { status: 'failed' },
      `PR on konfliktissa, eikä yrityksiä ole jäljellä (${ticket.attempts}). Ratkaise konfliktit käsin.`
    );
    return;
  }
  if (action === 'wait') {
    await ticketRef.update({ ciState: 'pending', updatedAt: Date.now() });
    return;
  }
  const result = state === 'failure' ? 'failure' : 'success';
  if (!(await claimCiState(db, ticketRef, result))) return;

  // If acting on the result fails or queues nothing, the claim is undone:
  // otherwise the ticket would sit in review with a recorded result that
  // nothing acts on, and the tick only rechecks pending CI.
  let acted = false;
  try {
    acted = await actOnCi(db, ticketId, action, {
      ticket,
      headSha: pr.head.sha,
      failureReport: () => failureReport(octokit, owner, repo, pr.head.sha),
    });
  } finally {
    if (!acted) {
      await rollBackCiClaim(db, ticketRef, result).catch(error =>
        console.error(`Rolling back CI state failed for ${ticketId}`, error)
      );
    }
  }
}

/**
 * Acts on a claimed CI result. Returns false when nothing happened (a fix
 * run could not be queued), so the claim is rolled back.
 */
async function actOnCi(
  db: Firestore,
  ticketId: string,
  action: Exclude<CiAction, 'wait' | 'resolve_conflicts'>,
  context: {
    ticket: Ticket;
    headSha: string;
    failureReport: () => Promise<string>;
  }
): Promise<boolean> {
  switch (action) {
    case 'merge':
      await mergeTicket(db, ticketId, context.headSha);
      return true;
    case 'hold_for_review':
      await addComment(
        db,
        ticketId,
        'system',
        ciActionComment('hold_for_review', context.ticket)
      );
      return true;
    case 'ready_for_manual_merge':
      await addComment(
        db,
        ticketId,
        'system',
        ciActionComment('ready_for_manual_merge', context.ticket)
      );
      return true;
    case 'give_up':
      await transitionTicket(
        db,
        ticketId,
        { status: 'failed' },
        `CI epäonnistui ${context.ticket.attempts} yrityksen jälkeen. Tiketti merkitty epäonnistuneeksi.`
      );
      return true;
    case 'fix': {
      const report = await context.failureReport();
      const runId = await enqueueRun(db, ticketId, 'fix_ci', {
        context: report,
      });
      if (!runId) return false;
      await addComment(
        db,
        ticketId,
        'system',
        'CI epäonnistui – agentti korjaa.'
      );
      return true;
    }
  }
}

/** The PR, once GitHub has worked out whether it can be merged. */
async function settledPull(
  octokit: ReturnType<typeof installationOctokit>,
  owner: string,
  repo: string,
  pullNumber: number
) {
  // GitHub computes mergeability in the background after a push; asking
  // starts it, and it is usually ready within a few seconds.
  for (let attempt = 0; attempt < 3; attempt++) {
    // react-doctor-disable-next-line react-doctor/async-await-in-loop
    const { data } = await octokit.pulls.get({
      owner,
      repo,
      pull_number: pullNumber,
    });
    if (data.mergeable !== null || attempt === 2) return data;
    // react-doctor-disable-next-line react-doctor/async-await-in-loop
    await sleep(2000);
  }
  return null;
}

/**
 * The base branch of a repository moved: PRs in review that now conflict
 * with it get a conflict fix run.
 */
export async function checkReviewConflicts(
  db: Firestore,
  repoFullName: string,
  branch: string
): Promise<void> {
  const projects = await db
    .collection('projects')
    .where('repoFullName', '==', repoFullName)
    .get();
  const affected = projects.docs
    .map(doc => docOf<Project>(doc))
    .filter(project => project.defaultBranch === branch);
  await Promise.all(
    affected.map(async project => {
      const tickets = await db
        .collection('tickets')
        .where('projectId', '==', project.id)
        .where('status', '==', 'review')
        .get();
      const { owner, repo } = splitRepo(project.repoFullName);
      const octokit = installationOctokit(project.installationId);
      await Promise.all(
        tickets.docs.map(async doc => {
          const prNumber = doc.get('prNumber') as number | null;
          if (!prNumber) return;
          const pr = await settledPull(octokit, owner, repo, prNumber);
          if (pr && hasConflicts(pr)) await evaluateTicketCi(db, doc.id);
        })
      );
    })
  );
}

/** Tickets of the repository's projects that match a field. */
async function repoTickets(
  db: Firestore,
  repoFullName: string,
  field: 'prNumber' | 'branch',
  value: number | string
): Promise<Ticket[]> {
  const projects = await db
    .collection('projects')
    .where('repoFullName', '==', repoFullName)
    .get();
  const matches = await Promise.all(
    projects.docs.map(project =>
      db
        .collection('tickets')
        .where('projectId', '==', project.id)
        .where(field, '==', value)
        .get()
    )
  );
  return matches.flatMap(snap => snap.docs.map(doc => docOf<Ticket>(doc)));
}

/**
 * The ticket that owns a PR. A split parent carries its current part's PR
 * number too; the part is the owner (see pickEventTicket).
 */
export async function ticketForPull(
  db: Firestore,
  repoFullName: string,
  prNumber: number
): Promise<string | null> {
  const tickets = await repoTickets(db, repoFullName, 'prNumber', prNumber);
  return pickEventTicket(tickets, prNumber);
}

/**
 * The ticket whose PR branch matches an event in a repository. Split parts
 * share a branch, so this returns null rather than guess between them.
 */
export async function ticketForBranch(
  db: Firestore,
  repoFullName: string,
  branch: string
): Promise<string | null> {
  const tickets = await repoTickets(db, repoFullName, 'branch', branch);
  return pickEventTicket(tickets);
}
