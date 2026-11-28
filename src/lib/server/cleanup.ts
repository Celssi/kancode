import { ExecutionsClient } from '@google-cloud/run';
import { FieldValue, type Firestore } from 'firebase-admin/firestore';
import { attachmentPrefix, pullCleanup } from '@shared/cleanup';
import { errorMessage, HttpError, httpStatusOf } from '@shared/errors';
import { docOf } from '@shared/firestore';
import { installationOctokit, splitRepo } from '@shared/github';
import type { Project, Ticket } from '@shared/types';
import { attachmentBucket } from '@/lib/server/attachments';

/**
 * Stops the ticket's active run: the Cloud Run execution is cancelled and
 * a queued or running run is closed as failed.
 */
export async function stopActiveRun(
  db: Firestore,
  runId: string | null | undefined
) {
  if (!runId) return;
  const runRef = db.collection('runs').doc(runId);
  const run = await runRef.get();
  if (!run.exists) return;
  const executionName = run.get('executionName') as string | null;
  if (executionName) {
    await new ExecutionsClient()
      .cancelExecution({ name: executionName })
      // The execution may have finished already; the run is closed below.
      .catch(error => console.error('Cancel failed', error));
  }
  if (['queued', 'running'].includes(run.get('status') as string)) {
    await runRef.update({
      status: 'failed',
      error: 'Peruttu.',
      finishedAt: Date.now(),
    });
  }
}

/** Closes the ticket's unmerged PR and deletes its branch. Best effort. */
async function cleanUpGithub(ticket: Ticket, project: Project | null) {
  const { closePull, deleteBranch } = pullCleanup(ticket);
  if (!project || (!closePull && !deleteBranch)) return;
  const { owner, repo } = splitRepo(project.repoFullName);
  const octokit = installationOctokit(project.installationId);
  if (closePull) {
    await octokit.pulls
      .update({ owner, repo, pull_number: closePull, state: 'closed' })
      .catch(error =>
        console.error(`Closing PR #${closePull} failed`, errorMessage(error))
      );
  }
  if (deleteBranch) {
    await octokit.git
      .deleteRef({ owner, repo, ref: `heads/${deleteBranch}` })
      .catch(error => {
        // 422: the branch is already gone.
        if (httpStatusOf(error) !== 422) {
          console.error(`Deleting ${deleteBranch} failed`, errorMessage(error));
        }
      });
  }
}

/** Removes the ticket from the tickets that waited on it. */
async function releaseDependents(db: Firestore, ticket: Ticket) {
  const dependents = await db
    .collection('tickets')
    .where('projectId', '==', ticket.projectId)
    .where('blockedBy', 'array-contains', ticket.id)
    .get();
  await Promise.all(
    dependents.docs.map(doc =>
      doc.ref.update({ blockedBy: FieldValue.arrayRemove(ticket.id) })
    )
  );
}

/**
 * Deletes a ticket and everything that belongs to it: the active run is
 * stopped, unmerged GitHub work is closed, and runs (with their logs),
 * comments, attachments and dependency links are removed.
 */
export async function deleteTicketCompletely(
  db: Firestore,
  ticketId: string,
  project?: Project | null
) {
  const ticketRef = db.collection('tickets').doc(ticketId);
  const snap = await ticketRef.get();
  if (!snap.exists) throw new HttpError(404, 'Tikettiä ei löydy.');
  const ticket = docOf<Ticket>(snap);
  const owner =
    project === undefined
      ? await db
          .collection('projects')
          .doc(ticket.projectId)
          .get()
          .then(p => (p.exists ? docOf<Project>(p) : null))
      : project;

  await stopActiveRun(db, ticket.currentRunId);
  await cleanUpGithub(ticket, owner);

  const runs = await db
    .collection('runs')
    .where('ticketId', '==', ticketId)
    .get();
  await Promise.all([
    ...runs.docs.map(run => db.recursiveDelete(run.ref)),
    attachmentBucket()
      .deleteFiles({ prefix: attachmentPrefix(ticketId) })
      .catch(error =>
        console.error('Deleting attachments failed', errorMessage(error))
      ),
    releaseDependents(db, ticket),
  ]);
  // The ticket with its comments.
  await db.recursiveDelete(ticketRef);
}

/** Disconnects a project: its tickets are deleted completely, then the project. */
export async function deleteProjectCompletely(
  db: Firestore,
  projectId: string
) {
  const projectRef = db.collection('projects').doc(projectId);
  const snap = await projectRef.get();
  if (!snap.exists) throw new HttpError(404, 'Projektia ei löydy.');
  const project = docOf<Project>(snap);
  const tickets = await db
    .collection('tickets')
    .where('projectId', '==', projectId)
    .get();
  // A few at a time: each deletion talks to Cloud Run, GitHub and Storage.
  const ids = tickets.docs.map(doc => doc.id);
  for (let i = 0; i < ids.length; i += 5) {
    // react-doctor-disable-next-line react-doctor/async-await-in-loop
    await Promise.all(
      ids.slice(i, i + 5).map(id => deleteTicketCompletely(db, id, project))
    );
  }
  // The project with its private MCP config.
  await db.recursiveDelete(projectRef);
}
