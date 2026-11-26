import type { Firestore } from 'firebase-admin/firestore';
import { ciStateFor, failureReport, hasWorkflows } from './ci.ts';
import { installationOctokit, splitRepo } from './github.ts';
import {
  MAX_ATTEMPTS,
  runStillActive,
  type Project,
  type Run,
  type RunKind,
  type Ticket,
} from './types.ts';

export async function addComment(
  db: Firestore,
  ticketId: string,
  author: 'user' | 'agent' | 'system',
  body: string
) {
  await db
    .collection('tickets')
    .doc(ticketId)
    .collection('comments')
    .add({ author, body, createdAt: Date.now() });
}

/**
 * Queues a new agent run for a ticket and moves the ticket to In progress.
 * Returns null when the ticket already has an active run.
 */
export async function enqueueRun(
  db: Firestore,
  ticketId: string,
  kind: RunKind,
  context = ''
): Promise<string | null> {
  const ticketRef = db.collection('tickets').doc(ticketId);
  const runRef = db.collection('runs').doc();
  return db.runTransaction(async tx => {
    const now = Date.now();
    const snap = await tx.get(ticketRef);
    if (!snap.exists) throw new Error('Tikettiä ei löydy.');
    const ticket = { id: snap.id, ...snap.data() } as Ticket;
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
    const run: Omit<Run, 'id'> = {
      ticketId,
      projectId: ticket.projectId,
      kind,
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
      attempts: (ticket.attempts ?? 0) + 1,
      updatedAt: now,
    });
    return runRef.id;
  });
}

async function load(db: Firestore, ticketId: string) {
  const ticketSnap = await db.collection('tickets').doc(ticketId).get();
  if (!ticketSnap.exists) return null;
  const ticket = { id: ticketSnap.id, ...ticketSnap.data() } as Ticket;
  const projectSnap = await db
    .collection('projects')
    .doc(ticket.projectId)
    .get();
  if (!projectSnap.exists) return null;
  const project = { id: projectSnap.id, ...projectSnap.data() } as Project;
  return { ticket, project };
}

/** Squash-merges the ticket's PR and moves it to Done. */
export async function mergeTicket(db: Firestore, ticketId: string) {
  const loaded = await load(db, ticketId);
  if (!loaded || !loaded.ticket.prNumber) return;
  const { ticket, project } = loaded;
  const { owner, repo } = splitRepo(project.repoFullName);
  const octokit = installationOctokit(project.installationId);
  try {
    await octokit.pulls.merge({
      owner,
      repo,
      pull_number: ticket.prNumber!,
      merge_method: 'squash',
      commit_title: `${ticket.title} (#${ticket.prNumber})`,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    await addComment(db, ticketId, 'system', `Merge epäonnistui: ${message}`);
    await db.collection('tickets').doc(ticketId).update({
      status: 'failed',
      updatedAt: Date.now(),
    });
    return;
  }
  if (ticket.branch) {
    await octokit.git
      .deleteRef({ owner, repo, ref: `heads/${ticket.branch}` })
      .catch(() => undefined);
  }
  await db.collection('tickets').doc(ticketId).update({
    status: 'done',
    ciState: 'success',
    updatedAt: Date.now(),
  });
  await addComment(db, ticketId, 'system', `PR #${ticket.prNumber} mergetty.`);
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
  const loaded = await load(db, ticketId);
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
  if (pr.state !== 'open') return;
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

  const ticketRef = db.collection('tickets').doc(ticketId);

  if (state === 'pending') {
    await ticketRef.update({ ciState: 'pending', updatedAt: Date.now() });
    return;
  }

  if (state === 'success' || state === 'none') {
    // Claim the transition so concurrent webhooks merge only once.
    const claimed = await db.runTransaction(async tx => {
      const fresh = await tx.get(ticketRef);
      if (fresh.get('status') !== 'review') return false;
      if (fresh.get('ciState') === 'success') return false;
      tx.update(ticketRef, { ciState: 'success', updatedAt: Date.now() });
      return true;
    });
    if (!claimed) return;
    if (ticket.review?.blocking) {
      // Unresolved review findings: a person decides whether to merge.
      await addComment(
        db,
        ticketId,
        'system',
        'CI on vihreä, mutta katselmoinnissa jäi korjaamattomia löydöksiä. Tarkista PR ja mergeä käsin.'
      );
    } else if (project.mergePolicy === 'auto') {
      await mergeTicket(db, ticketId);
    } else {
      await addComment(
        db,
        ticketId,
        'system',
        'CI on vihreä – valmis mergettäväksi.'
      );
    }
    return;
  }

  // failure
  const claimed = await db.runTransaction(async tx => {
    const fresh = await tx.get(ticketRef);
    if (fresh.get('status') !== 'review') return false;
    if (fresh.get('ciState') === 'failure') return false;
    tx.update(ticketRef, { ciState: 'failure', updatedAt: Date.now() });
    return true;
  });
  if (!claimed) return;
  if ((ticket.attempts ?? 0) >= MAX_ATTEMPTS) {
    await ticketRef.update({ status: 'failed', updatedAt: Date.now() });
    await addComment(
      db,
      ticketId,
      'system',
      `CI epäonnistui ${ticket.attempts} yrityksen jälkeen. Tiketti merkitty epäonnistuneeksi.`
    );
    return;
  }
  const report = await failureReport(octokit, owner, repo, pr.head.sha);
  await addComment(db, ticketId, 'system', 'CI epäonnistui – agentti korjaa.');
  await enqueueRun(db, ticketId, 'fix_ci', report);
}

/** Finds the open ticket whose PR branch matches a push in a repository. */
export async function ticketForBranch(
  db: Firestore,
  repoFullName: string,
  branch: string
): Promise<string | null> {
  const projects = await db
    .collection('projects')
    .where('repoFullName', '==', repoFullName)
    .get();
  for (const project of projects.docs) {
    const tickets = await db
      .collection('tickets')
      .where('projectId', '==', project.id)
      .where('branch', '==', branch)
      .limit(1)
      .get();
    if (!tickets.empty) return tickets.docs[0].id;
  }
  return null;
}
