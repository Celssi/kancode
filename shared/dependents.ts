import type { Firestore } from 'firebase-admin/firestore';
import { isWaiting, pendingBlockers } from './dependencies.ts';
import { enqueueRun } from './enqueue.ts';
import { docOf } from './firestore.ts';
import { enqueueOptionsForSplitPart } from './splitChainContext.ts';
import { addComment, ticketsById } from './tickets.ts';
import type { Project, Ticket } from './types.ts';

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
