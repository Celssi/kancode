import type { Firestore } from 'firebase-admin/firestore';
import { ciStateFor } from './ci.ts';
import { decideDeployState, finishDeploy, startDeploy } from './deploy.ts';
import { errorMessage, httpStatusOf } from './errors.ts';
import { installationOctokit, splitRepo } from './github.ts';
import { notifyDeploy } from './notify.ts';
import { addComment, loadTicket } from './tickets.ts';
import { transitionTicket } from './transitions.ts';
import type { DeployState, TicketDeploy } from './types.ts';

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
