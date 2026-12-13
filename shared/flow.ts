import { setTimeout as sleep } from 'node:timers/promises';
import type { DocumentReference, Firestore } from 'firebase-admin/firestore';
import { ciStateFor, failureReport, hasWorkflows } from './ci.ts';
import { isWaiting, pendingBlockers } from './dependencies.ts';
import { HttpError, errorMessage, httpStatusOf } from './errors.ts';
import { docOf } from './firestore.ts';
import { installationOctokit, splitRepo } from './github.ts';
import { enqueueOptionsForSplitPart } from './splitChainContext.ts';
import { decideDeployState, finishDeploy, startDeploy } from './deploy.ts';
import { notifyDeploy, notifyTicket } from './notify.ts';
import { pickEventTicket } from './ticketMatch.ts';
import { runTargetFor } from './llm.ts';
import { testGateHoldsMerge } from './testGate.ts';
import {
  APP_SETTINGS_PATH,
  MAX_ATTEMPTS,
  runStillActive,
  type Project,
  type Run,
  type CiState,
  type DeployState,
  type MergePolicy,
  type RunKind,
  type Ticket,
  type TicketDeploy,
  type TicketRisk,
  type AppSettings,
} from './types.ts';

type CommentAuthor = 'user' | 'agent' | 'system';

export async function addComment(
  db: Firestore,
  ticketId: string,
  author: CommentAuthor,
  body: string
) {
  await db
    .collection('tickets')
    .doc(ticketId)
    .collection('comments')
    .add({ author, body, createdAt: Date.now() });
}

/**
 * Updates a ticket (stamping `updatedAt`), optionally explains the change
 * with a system comment, and notifies the user's devices when the new
 * status is one they want to hear about.
 */
export async function transitionTicket(
  db: Firestore,
  ticketId: string,
  patch: Partial<Omit<Ticket, 'id'>>,
  comment?: string
) {
  await db
    .collection('tickets')
    .doc(ticketId)
    .update({ ...patch, updatedAt: Date.now() });
  await afterTransition(db, ticketId, patch, comment);
}

/**
 * What follows a ticket update: the comment, the notification and, when it
 * is done, its waiting dependents. For callers that update the ticket in
 * their own transaction.
 */
export async function afterTransition(
  db: Firestore,
  ticketId: string,
  patch: Partial<Omit<Ticket, 'id'>>,
  comment?: string
) {
  if (comment) await addComment(db, ticketId, 'system', comment);
  if (patch.status) await notifyTicket(db, ticketId, patch.status);
  if (patch.status === 'done') {
    await queueUnblocked(db, ticketId).catch(error =>
      console.error('Starting dependent tickets failed', error)
    );
  }
}

/** Tickets by id; ids that no longer exist are left out. */
export async function ticketsById(
  db: Firestore,
  ids: readonly string[]
): Promise<Map<string, Ticket>> {
  if (ids.length === 0) return new Map();
  const snaps = await db.getAll(
    ...ids.map(id => db.collection('tickets').doc(id))
  );
  return new Map(
    snaps
      .filter(snap => snap.exists)
      .map(snap => [snap.id, docOf<Ticket>(snap)])
  );
}

/**
 * A ticket is done: tickets waiting in Todo for it are queued once all
 * their blockers are done. Dispatch starts them (the caller, the runner
 * when it finishes, or the tick).
 */
export async function queueUnblocked(db: Firestore, doneId: string) {
  const done = await db.collection('tickets').doc(doneId).get();
  if (!done.exists) return;
  const dependents = await db
    .collection('tickets')
    .where('projectId', '==', done.get('projectId'))
    .where('blockedBy', 'array-contains', doneId)
    .get();
  const waiting = dependents.docs
    .map(doc => docOf<Ticket>(doc))
    .filter(isWaiting);
  await Promise.all(
    waiting.map(async ticket => {
      const blockers = await ticketsById(db, ticket.blockedBy ?? []);
      if (pendingBlockers(ticket, blockers).length > 0) return;
      const projectSnap = await db
        .collection('projects')
        .doc(ticket.projectId)
        .get();
      const project = projectSnap.exists ? docOf<Project>(projectSnap) : null;
      const splitExtras = project
        ? await enqueueOptionsForSplitPart(db, ticket, project)
        : {};
      const runId = await enqueueRun(db, ticket.id, 'implement', {
        restart: false,
        countsAttempt: true,
        ...splitExtras,
      });
      if (runId) {
        await addComment(
          db,
          ticket.id,
          'system',
          'Riippuvuudet ovat valmiita – agentti aloittaa.'
        );
      }
    })
  );
}

/** The ticket's attempt count after queueing a run. Pure. */
export function nextAttempts(
  attempts: number,
  options: { restart: boolean; countsAttempt: boolean }
): number {
  if (options.restart) return 1;
  return options.countsAttempt ? attempts + 1 : attempts;
}

/**
 * Queues a new agent run for a ticket and moves the ticket to In progress.
 * The run goes where the ticket's own target or, without one, the board's
 * Lokaali / Pilvi toggle points right now.
 * Returns null when the ticket already has an active run.
 */
export async function enqueueRun(
  db: Firestore,
  ticketId: string,
  kind: RunKind,
  options: {
    /** Extra input for the agent (CI report, conversation). */
    context?: string;
    /** A fresh start from the user: attempts and CI state start over. */
    restart?: boolean;
    /**
     * False for runs a person asked for (review comments): they do not use
     * up the automatic attempts that stop a CI fix loop.
     */
    countsAttempt?: boolean;
    /** The owner approved the risk assessment; the runner skips it. */
    riskApproved?: boolean;
  } = {}
): Promise<string | null> {
  const {
    context = '',
    restart = false,
    countsAttempt = true,
    riskApproved = false,
  } = options;
  const ticketRef = db.collection('tickets').doc(ticketId);
  const runRef = db.collection('runs').doc();
  const settingsRef = db.doc(APP_SETTINGS_PATH);
  return db.runTransaction(async tx => {
    const now = Date.now();
    const [snap, settingsSnap] = await Promise.all([
      tx.get(ticketRef),
      tx.get(settingsRef),
    ]);
    if (!snap.exists) throw new HttpError(404, 'Tikettiä ei löydy.');
    const ticket = docOf<Ticket>(snap);
    if (ticket.currentRunId) {
      const currentRef = db.collection('runs').doc(ticket.currentRunId);
      const current = await tx.get(currentRef);
      const state = {
        status: current.get('status') as string | undefined,
        heartbeatAt: current.get('heartbeatAt') as number | undefined,
        startedAt: current.get('startedAt') as number | undefined,
      };
      if (current.exists && runStillActive(state, now)) return null;
      if (current.exists && state.status === 'running') {
        tx.update(currentRef, {
          status: 'failed',
          error: 'Ajo pysähtyi ilman tilapäivitystä.',
          finishedAt: now,
        });
      }
    }
    const settings = settingsSnap.data() as AppSettings | undefined;
    const run: Omit<Run, 'id'> = {
      ticketId,
      projectId: ticket.projectId,
      kind,
      priority: ticket.priority ?? 'normal',
      ...(riskApproved ? { riskApproved: true } : {}),
      runnerExecutor: runTargetFor(settings, ticket),
      ...(ticket.runnerTarget ? { targetFromTicket: true } : {}),
      status: 'queued',
      phase: 'starting',
      context,
      costUsd: 0,
      turns: 0,
      summary: '',
      error: null,
      executionName: null,
      startedAt: now,
      finishedAt: null,
    };
    tx.set(runRef, run);
    tx.update(ticketRef, {
      // Todo is the agent queue; dispatch moves the ticket on when the run starts.
      status: 'todo',
      currentRunId: runRef.id,
      attempts: nextAttempts(ticket.attempts ?? 0, { restart, countsAttempt }),
      // A fresh start is assessed again: the ticket may have changed.
      ...(restart ? { ciState: 'none', risk: null, ollamaAutoRetries: 0 } : {}),
      updatedAt: now,
    });
    return runRef.id;
  });
}

/** The context an approved implementation run gets. Pure. */
export function approvedContext(
  risk: Pick<TicketRisk, 'level' | 'summary' | 'plan'>,
  note: string
): string {
  return [
    `Risk level ${risk.level}: ${risk.summary}`,
    `Plan:\n${risk.plan}`,
    note.trim() ? `Note from the owner:\n${note.trim()}` : '',
  ]
    .filter(Boolean)
    .join('\n\n');
}

/** A ticket and its project, or null when either is gone. */
export async function loadTicket(db: Firestore, ticketId: string) {
  const ticketSnap = await db.collection('tickets').doc(ticketId).get();
  if (!ticketSnap.exists) return null;
  const ticket = docOf<Ticket>(ticketSnap);
  const projectSnap = await db
    .collection('projects')
    .doc(ticket.projectId)
    .get();
  if (!projectSnap.exists) return null;
  return { ticket, project: docOf<Project>(projectSnap) };
}

/**
 * Squash-merges the ticket's PR and moves it to Done. With `headSha` the
 * merge only goes through while that commit is still the PR's head: a
 * commit pushed after CI was read waits for its own checks.
 */
export async function mergeTicket(
  db: Firestore,
  ticketId: string,
  headSha?: string
) {
  const loaded = await loadTicket(db, ticketId);
  const prNumber = loaded?.ticket.prNumber;
  if (!loaded || !prNumber) return;
  const { ticket, project } = loaded;
  const { owner, repo } = splitRepo(project.repoFullName);
  const octokit = installationOctokit(project.installationId);
  let mergeSha: string;
  try {
    const { data } = await octokit.pulls.merge({
      owner,
      repo,
      pull_number: prNumber,
      merge_method: 'squash',
      commit_title: `${ticket.title} (#${prNumber})`,
      ...(headSha ? { sha: headSha } : {}),
    });
    mergeSha = data.sha;
  } catch (error) {
    if (headSha && httpStatusOf(error) === 409) {
      // The head moved after CI was read; its own checks decide next.
      await db
        .collection('tickets')
        .doc(ticketId)
        .update({ ciState: 'pending', updatedAt: Date.now() });
      return;
    }
    await transitionTicket(
      db,
      ticketId,
      { status: 'failed' },
      `Merge epäonnistui: ${errorMessage(error)}`
    );
    return;
  }
  if (ticket.branch) {
    await octokit.git
      .deleteRef({ owner, repo, ref: `heads/${ticket.branch}` })
      // The branch may already be gone (GitHub's auto-delete); the merge stands.
      .catch(() => undefined);
  }
  await startDeploy(db, ticketId, mergeSha);
  await transitionTicket(
    db,
    ticketId,
    { status: 'done', ciState: 'success' },
    `PR #${prNumber} mergetty.`
  );
}

const DEPLOY_COMMENT: Record<'success' | 'failure', string> = {
  success: 'Deploy valmis.',
  failure: 'Deploy epäonnistui – tarkista päähaaran tarkistukset.',
};

/**
 * Reads the checks on a ticket's merge commit and records a finished
 * deploy once per result, with a comment and a notification. Returns the state it
 * recorded, or null when nothing changed.
 */
export async function checkDeploy(
  db: Firestore,
  ticketId: string
): Promise<DeployState | null> {
  const loaded = await loadTicket(db, ticketId);
  const deploy = loaded?.ticket.deploy;
  // A failed deploy is still read: a re-run of the checks can turn it green.
  if (!loaded || !deploy || deploy.state === 'success') return null;
  const { owner, repo } = splitRepo(loaded.project.repoFullName);
  const { state: ci } = await ciStateFor(
    installationOctokit(loaded.project.installationId),
    owner,
    repo,
    deploy.sha
  );
  const state = decideDeployState(ci);
  if (!state || state === 'pending') return null;

  const ref = db.collection('tickets').doc(ticketId);
  const changed = await db.runTransaction(async tx => {
    const snap = await tx.get(ref);
    const next = finishDeploy(
      snap.get('deploy') as TicketDeploy | null | undefined,
      deploy.sha,
      state,
      Date.now()
    );
    if (!next) return false;
    tx.update(ref, { deploy: next });
    return true;
  });
  if (!changed) return null;
  await addComment(db, ticketId, 'system', DEPLOY_COMMENT[state]);
  await notifyDeploy(db, ticketId, state);
  return state;
}

export type CiAction =
  | 'resolve_conflicts'
  | 'wait'
  | 'merge'
  | 'hold_for_review'
  | 'ready_for_manual_merge'
  | 'fix'
  | 'give_up';

/** Whether GitHub says the PR conflicts with its base branch. Pure. */
export function hasConflicts(pr: {
  mergeable?: boolean | null;
  mergeable_state?: string;
}): boolean {
  return pr.mergeable === false || pr.mergeable_state === 'dirty';
}

/**
 * What to do with a PR in review, given its CI state. A conflict comes
 * first: CI often does not even run on a PR that cannot be merged. Pure.
 */
export function decideCiAction(input: {
  state: CiState;
  reviewBlocking: boolean;
  mergePolicy: MergePolicy;
  attempts: number;
  conflict?: boolean;
  /**
   * A fix_ci run changed existing tests or added skips. Auto-merge is held
   * the same way as a blocking review. Implementation and address_review
   * runs do not set this.
   */
  testGateHold?: boolean;
}): CiAction {
  if (input.conflict) {
    return input.attempts >= MAX_ATTEMPTS ? 'give_up' : 'resolve_conflicts';
  }
  if (input.state === 'pending') return 'wait';
  if (input.state === 'failure') {
    return input.attempts >= MAX_ATTEMPTS ? 'give_up' : 'fix';
  }
  // Success, or a repository without CI.
  if (input.reviewBlocking || input.testGateHold) return 'hold_for_review';
  return input.mergePolicy === 'auto' ? 'merge' : 'ready_for_manual_merge';
}

const REVIEW_HOLD =
  'CI on vihreä, mutta katselmoinnissa jäi korjaamattomia löydöksiä. Tarkista PR ja mergeä käsin.';

/** The ticket comment for a green PR that is not merged automatically. Pure. */
export function ciActionComment(
  action: 'hold_for_review' | 'ready_for_manual_merge',
  ticket: Pick<Ticket, 'review' | 'testGateHold'>
): string {
  if (action === 'ready_for_manual_merge') {
    return 'CI on vihreä – valmis mergettäväksi.';
  }
  const gate = testGateHoldsMerge(ticket.testGateHold)
    ? (ticket.testGateHold?.reason.trim() ?? '')
    : '';
  if (ticket.review?.blocking && gate) return `${REVIEW_HOLD}\n\n${gate}`;
  if (gate) return gate;
  return REVIEW_HOLD;
}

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

/**
 * Whether a CI claim is rolled back so the next webhook or tick evaluates
 * the PR again: only while the ticket is still in review with the claimed
 * state, so a merge, a fix run or a newer result stands. Pure.
 */
export function ciClaimRollback(
  fresh: { status?: unknown; ciState?: unknown },
  claimed: 'success' | 'failure'
): boolean {
  return fresh.status === 'review' && fresh.ciState === claimed;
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
 * What a PR closed on GitHub does to its ticket: merged → Done, closed
 * unmerged while in review → Backlog. A closed PR runs no more CI, so a
 * pending CI state is cleared either way. Pure.
 */
export function closedPullTransition(
  merged: boolean,
  ticket: { status?: unknown; ciState?: unknown },
  prNumber: number
): {
  patch: Partial<Pick<Ticket, 'status' | 'ciState'>>;
  comment?: string;
} | null {
  const patch: Partial<Pick<Ticket, 'status' | 'ciState'>> =
    ticket.ciState === 'pending' ? { ciState: 'none' } : {};
  let comment: string | undefined;
  if (merged && ticket.status !== 'done') {
    patch.status = 'done';
    comment = `PR #${prNumber} mergetty GitHubissa.`;
  } else if (!merged && ticket.status === 'review') {
    patch.status = 'backlog';
    comment = `PR #${prNumber} suljettiin ilman mergeä.`;
  }
  if (Object.keys(patch).length === 0) return null;
  return comment ? { patch, comment } : { patch };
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
