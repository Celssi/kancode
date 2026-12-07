import type { Firestore } from 'firebase-admin/firestore';
import { docOf } from './firestore.ts';
import type { CiState, DeployState, Ticket, TicketDeploy } from './types.ts';

/*
 * Deploy tracking: a merged ticket's deploy is the checks on its merge
 * commit in the default branch. In a repo deployed by Cloud Build's GitHub
 * trigger the build reports there, and it deploys as its last step, so a
 * green build means the change is live.
 */

/** How often the tick asks GitHub about a deploy whose result never came. */
export const DEPLOY_RECHECK_MS = 10 * 60 * 1000;
/** After this the tick stops asking: no checks report on the merge commit. */
export const DEPLOY_WATCH_MS = 24 * 60 * 60 * 1000;

/** The deploy state the merge commit's checks mean; null = still running. Pure. */
export function decideDeployState(ci: CiState): DeployState | null {
  if (ci === 'success') return 'success';
  if (ci === 'failure') return 'failure';
  // 'none': the checks have not registered yet.
  return null;
}

/** A fresh deploy record for a merge commit. Pure. */
export function pendingDeploy(sha: string, now: number): TicketDeploy {
  return { state: 'pending', sha, mergedAt: now, finishedAt: null };
}

/**
 * The ticket's deploy after the merge commit's checks reached `state`, or
 * null when nothing changes: unknown commit, the result already recorded,
 * or no result yet. Pure, so repeated webhooks are harmless.
 */
export function finishDeploy(
  current: TicketDeploy | null | undefined,
  sha: string,
  state: DeployState | null,
  now: number
): TicketDeploy | null {
  if (!current || current.sha !== sha || !state) return null;
  if (current.state === state) return null;
  // A pending deploy finishes; a failed one can still turn green on a
  // re-run. A success stays: a later flaky check does not undo a deploy.
  if (current.state === 'success') return null;
  if (state === 'pending') return null;
  return { ...current, state, finishedAt: now };
}

/** Whether the tick should ask GitHub about a pending deploy. Pure. */
export function deployRecheckDue(
  deploy: TicketDeploy | null | undefined,
  now: number
): boolean {
  if (deploy?.state !== 'pending') return false;
  const age = now - deploy.mergedAt;
  return age >= DEPLOY_RECHECK_MS && age < DEPLOY_WATCH_MS;
}

/**
 * Starts tracking the deploy of a merged ticket. Idempotent: the merge
 * call and GitHub's "closed" webhook both report the same commit.
 */
export async function startDeploy(
  db: Firestore,
  ticketId: string,
  sha: string
): Promise<void> {
  const ref = db.collection('tickets').doc(ticketId);
  await db.runTransaction(async tx => {
    const snap = await tx.get(ref);
    if (!snap.exists) return;
    const current = snap.get('deploy') as TicketDeploy | null | undefined;
    if (current?.sha === sha) return;
    tx.update(ref, { deploy: pendingDeploy(sha, Date.now()) });
  });
}

/** Tickets in a repository whose merge commit is `sha`. */
export async function ticketsForMergeCommit(
  db: Firestore,
  repoFullName: string,
  sha: string
): Promise<string[]> {
  const projects = await db
    .collection('projects')
    .where('repoFullName', '==', repoFullName)
    .get();
  const matches = await Promise.all(
    projects.docs.map(project =>
      db
        .collection('tickets')
        .where('projectId', '==', project.id)
        .where('deploy.sha', '==', sha)
        .get()
    )
  );
  return matches.flatMap(snap => snap.docs.map(doc => doc.id));
}

/** Pending deploys the tick should ask GitHub about. */
export async function dueDeploys(
  db: Firestore,
  now: number
): Promise<string[]> {
  const pending = await db
    .collection('tickets')
    .where('deploy.state', '==', 'pending')
    .get();
  return pending.docs
    .map(doc => docOf<Ticket>(doc))
    .filter(ticket => deployRecheckDue(ticket.deploy, now))
    .map(ticket => ticket.id);
}
