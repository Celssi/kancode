import { ExecutionsClient } from '@google-cloud/run';
import type { Firestore } from 'firebase-admin/firestore';
import { HttpError } from '@shared/errors';
import {
  addComment,
  approvedContext,
  enqueueRun,
  loadTicket,
  transitionTicket,
} from '@shared/flow';
import type { TicketComment, TicketRisk } from '@shared/types';
import { dispatch } from '@/lib/server/runs';

/*
 * What a user can do to a ticket, shared by the REST routes and the MCP
 * server. Expected failures throw HttpError.
 */

/** Queues the agent for a ticket (Start / Run again). */
export async function startTicket(db: Firestore, ticketId: string) {
  // A fresh start from the user: attempts, CI state and risk start over.
  const runId = await enqueueRun(db, ticketId, 'implement', {
    restart: true,
  });
  if (!runId) throw new HttpError(409, 'Tiketillä on jo käynnissä oleva ajo.');
  await dispatch();
  return { runId };
}

/** Posts the user's reply and, if the agent was waiting for it, resumes. */
export async function answerTicket(
  db: Firestore,
  ticketId: string,
  body: string
) {
  const ticketRef = db.collection('tickets').doc(ticketId);
  await addComment(db, ticketId, 'user', body);
  const ticket = await ticketRef.get();
  if (ticket.get('status') !== 'needs_input') return { resumed: false };

  const comments = await ticketRef
    .collection('comments')
    .orderBy('createdAt')
    .get();
  const thread = comments.docs
    .map(doc => doc.data() as TicketComment)
    .map(c => `${c.author}: ${c.body}`)
    .join('\n\n');
  const runId = await enqueueRun(db, ticketId, 'resume', { context: thread });
  await dispatch();
  return { resumed: Boolean(runId) };
}

/** Stops the ticket's active run and returns the ticket to the backlog. */
export async function cancelTicket(db: Firestore, ticketId: string) {
  const ticket = await db.collection('tickets').doc(ticketId).get();
  if (!ticket.exists) throw new HttpError(404, 'Tikettiä ei löydy.');
  const runId = ticket.get('currentRunId') as string | null | undefined;
  if (runId) {
    const runRef = db.collection('runs').doc(runId);
    const run = await runRef.get();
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
  await transitionTicket(
    db,
    ticketId,
    { status: 'backlog', currentRunId: null },
    'Ajo peruttiin.'
  );
  await dispatch();
  return { ok: true };
}

/**
 * The owner's answer to a risk assessment: approving queues the
 * implementation with the assessed plan; rejecting returns the ticket to
 * the backlog.
 */
export async function decideRisk(
  db: Firestore,
  ticketId: string,
  decision: { approve: boolean; note?: string }
) {
  const loaded = await loadTicket(db, ticketId);
  if (!loaded) throw new HttpError(404, 'Tikettiä ei löydy.');
  const { ticket } = loaded;
  const risk = ticket.risk;
  if (ticket.status !== 'needs_approval' || !risk) {
    throw new HttpError(409, 'Tiketti ei odota lupaa.');
  }
  const note = decision.note?.trim() ?? '';
  const decided: TicketRisk = {
    ...risk,
    decision: decision.approve ? 'approved' : 'rejected',
    decidedAt: Date.now(),
  };

  if (!decision.approve) {
    await transitionTicket(
      db,
      ticketId,
      { status: 'backlog', risk: decided },
      `Riskiarvio hylättiin – tiketti palasi backlogiin.${note ? `\n\n${note}` : ''}`
    );
    return { started: false };
  }

  await transitionTicket(
    db,
    ticketId,
    { risk: decided },
    `Riskiarvio hyväksyttiin – agentti toteuttaa suunnitelman.${note ? `\n\n${note}` : ''}`
  );
  const runId = await enqueueRun(db, ticketId, 'implement', {
    context: approvedContext(risk, note),
    riskApproved: true,
    // The assessment run already counted; approving is not a retry.
    countsAttempt: false,
  });
  await dispatch();
  return { started: Boolean(runId) };
}
