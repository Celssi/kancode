import type { Firestore } from 'firebase-admin/firestore';
import { HttpError } from '@shared/errors';
import {
  addComment,
  approvedContext,
  enqueueRun,
  loadTicket,
  ticketsById,
  transitionTicket,
} from '@shared/flow';
import {
  createsCycle,
  MAX_BLOCKERS,
  pendingBlockers,
} from '@shared/dependencies';
import { continuationEnqueueOptions } from '@shared/continuation';
import { docOf } from '@shared/firestore';
import { reviewFixContext } from '@shared/reviewFix';
import { splitChainImplementContext } from '@shared/splitChain';
import { loadSplitChainContext } from '@shared/splitChainContext';
import { createSplitChain, mayProposeAutoSplit } from '@shared/splitApply';
import type { Ticket, TicketComment, TicketRisk } from '@shared/types';
import { stopActiveRun } from '@/lib/server/cleanup';
import { dispatch } from '@/lib/server/runs';

/*
 * What a user can do to a ticket, shared by the REST routes and the MCP
 * server. Expected failures throw HttpError.
 */

/**
 * Queues the agent for a ticket (Start / Run again). A ticket whose
 * blockers are unfinished waits in Todo instead; it starts when the last
 * one is done.
 */
export async function startTicket(
  db: Firestore,
  ticketId: string
): Promise<{ runId: string | null; waitingFor: string[] }> {
  const loaded = await loadTicket(db, ticketId);
  if (!loaded) throw new HttpError(404, 'Tikettiä ei löydy.');
  const { ticket } = loaded;
  if ((ticket.splitIntoTicketIds?.length ?? 0) > 0) {
    throw new HttpError(
      409,
      'Tiketti on pilkottu. Avaa osat ja aja ne, ei päätikettiä.'
    );
  }
  const pending = pendingBlockers(
    ticket,
    await ticketsById(db, ticket.blockedBy ?? [])
  );
  if (pending.length > 0) {
    if (ticket.currentRunId) {
      throw new HttpError(409, 'Tiketillä on jo käynnissä oleva ajo.');
    }
    const titles = pending.map(blocker => blocker.title);
    await transitionTicket(
      db,
      ticketId,
      { status: 'todo', order: Date.now() },
      `Odottaa tikettejä: ${titles.map(t => `“${t}”`).join(', ')}. Agentti aloittaa, kun ne ovat valmiita.`
    );
    return { runId: null, waitingFor: titles };
  }
  // A fresh start from the user: attempts, CI state and risk start over.
  const runId = await enqueueRun(db, ticketId, 'implement', {
    restart: true,
  });
  if (!runId) throw new HttpError(409, 'Tiketillä on jo käynnissä oleva ajo.');
  await dispatch();
  return { runId, waitingFor: [] };
}

/**
 * Sends the review's findings to the agent on the same branch
 * (`address_review`, like a GitHub comment): no restart, so risk, CI state
 * and the Ollama retry count stay. The ticket must still be in review with
 * a blocking review and no active run.
 */
export async function addressReviewFindings(
  db: Firestore,
  ticketId: string
): Promise<{ runId: string | null }> {
  const loaded = await loadTicket(db, ticketId);
  if (!loaded) throw new HttpError(404, 'Tikettiä ei löydy.');
  const { ticket } = loaded;
  if (ticket.status !== 'review') {
    throw new HttpError(409, 'Tiketti ei ole katselmoinnissa.');
  }
  if (!ticket.review?.blocking) {
    throw new HttpError(409, 'Katselmoinnissa ei ole estäviä löydöksiä.');
  }
  if (ticket.currentRunId) {
    throw new HttpError(409, 'Tiketillä on jo käynnissä oleva ajo.');
  }
  const runId = await enqueueRun(db, ticketId, 'address_review', {
    context: reviewFixContext(ticket.review),
    countsAttempt: false,
  });
  if (runId) {
    await addComment(
      db,
      ticketId,
      'system',
      'Katselmoinnin löydökset lähetetty agentille.'
    );
    await dispatch();
  }
  return { runId };
}

/**
 * Queues another implement run without restart: branch, risk and
 * Ollama auto-retry count stay; the agent gets prior-work context.
 */
export async function continueTicket(
  db: Firestore,
  ticketId: string,
  options: { context?: string } = {}
): Promise<{ runId: string | null; waitingFor: string[] }> {
  const loaded = await loadTicket(db, ticketId);
  if (!loaded) throw new HttpError(404, 'Tikettiä ei löydy.');
  const { ticket } = loaded;
  if ((ticket.splitIntoTicketIds?.length ?? 0) > 0) {
    throw new HttpError(
      409,
      'Tiketti on pilkottu. Jatka pilkon osia, ei päätikettiä.'
    );
  }
  const pending = pendingBlockers(
    ticket,
    await ticketsById(db, ticket.blockedBy ?? [])
  );
  if (pending.length > 0) {
    if (ticket.currentRunId) {
      throw new HttpError(409, 'Tiketillä on jo käynnissä oleva ajo.');
    }
    const titles = pending.map(blocker => blocker.title);
    await transitionTicket(
      db,
      ticketId,
      { status: 'todo', order: Date.now() },
      `Odottaa tikettejä: ${titles.map(t => `“${t}”`).join(', ')}. Agentti aloittaa, kun ne ovat valmiita.`
    );
    return { runId: null, waitingFor: titles };
  }
  const context =
    options.context?.trim() ||
    'Jatka tikettiä. Hyödynnä branchin aiempi työ ja commit-historia.';
  const runId = await enqueueRun(
    db,
    ticketId,
    'implement',
    continuationEnqueueOptions(ticket, context)
  );
  if (!runId) throw new HttpError(409, 'Tiketillä on jo käynnissä oleva ajo.');
  await dispatch();
  return { runId, waitingFor: [] };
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
  await stopActiveRun(
    db,
    ticket.get('currentRunId') as string | null | undefined
  );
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
      { status: 'backlog', risk: decided, splitProposal: null },
      `Riskiarvio hylättiin – tiketti palasi backlogiin.${note ? `\n\n${note}` : ''}`
    );
    return { started: false };
  }

  const proposal = ticket.splitProposal ?? [];
  if (proposal.length > 0 && mayProposeAutoSplit(ticket)) {
    await transitionTicket(
      db,
      ticketId,
      { risk: decided },
      `Riskiarvio hyväksyttiin – tiketti pilkotaan ${proposal.length} osaan.${note ? `\n\n${note}` : ''}`
    );
    await createSplitChain(db, ticketId, proposal, { note });
    return { started: true };
  }

  const partIds = ticket.splitIntoTicketIds ?? [];
  const implementOn = partIds[0] ?? ticketId;
  await transitionTicket(
    db,
    ticketId,
    { risk: decided, ...(partIds.length > 0 ? { status: 'backlog' } : {}) },
    partIds.length > 0
      ? `Riskiarvio hyväksyttiin – ensimmäinen osa jonoon.${note ? `\n\n${note}` : ''}`
      : `Riskiarvio hyväksyttiin – agentti toteuttaa suunnitelman.${note ? `\n\n${note}` : ''}`
  );
  let context = approvedContext(risk, note);
  if (partIds.length > 0) {
    const partSnap = await db.collection('tickets').doc(implementOn).get();
    const partTicket = partSnap.exists ? docOf<Ticket>(partSnap) : ticket;
    const chain = await loadSplitChainContext(db, partTicket);
    const part = chain.parts[0] ?? partTicket;
    context = splitChainImplementContext(
      { ...ticket, risk: decided },
      part,
      1,
      chain.parts.length || partIds.length,
      note
    );
  }
  const runId = await enqueueRun(db, implementOn, 'implement', {
    context,
    riskApproved: true,
    countsAttempt: false,
  });
  await dispatch();
  return { started: Boolean(runId) };
}

/**
 * Moves an idle ticket to Backlog or Done by hand. Done goes through
 * `transitionTicket`, so tickets waiting for this one start.
 */
export async function moveTicket(
  db: Firestore,
  ticketId: string,
  status: 'backlog' | 'done'
) {
  const loaded = await loadTicket(db, ticketId);
  if (!loaded) throw new HttpError(404, 'Tikettiä ei löydy.');
  if (loaded.ticket.currentRunId) {
    throw new HttpError(409, 'Pysäytä agentti ensin.');
  }
  await transitionTicket(db, ticketId, { status, order: Date.now() });
  if (status === 'done') await dispatch();
  return { ok: true };
}

/**
 * Sets the tickets this one waits on. They must be other tickets of the
 * same project, and the links may not form a loop. A waiting ticket whose
 * last blocker is removed starts.
 */
export async function setBlockers(
  db: Firestore,
  ticketId: string,
  blockedBy: string[]
) {
  const loaded = await loadTicket(db, ticketId);
  if (!loaded) throw new HttpError(404, 'Tikettiä ei löydy.');
  const { ticket } = loaded;
  const ids = [...new Set(blockedBy)].filter(id => id !== ticketId);
  if (ids.length > MAX_BLOCKERS) {
    throw new HttpError(400, `Enintään ${MAX_BLOCKERS} riippuvuutta.`);
  }
  const project = await db
    .collection('tickets')
    .where('projectId', '==', ticket.projectId)
    .get();
  const byId = new Map(project.docs.map(doc => [doc.id, docOf<Ticket>(doc)]));
  if (ids.some(id => !byId.has(id))) {
    throw new HttpError(
      400,
      'Riippuvuuksien pitää olla saman projektin tikettejä.'
    );
  }
  if (createsCycle(ticketId, ids, byId)) {
    throw new HttpError(400, 'Riippuvuudet muodostaisivat silmukan.');
  }
  await transitionTicket(db, ticketId, { blockedBy: ids });
  const waiting = ticket.status === 'todo' && !ticket.currentRunId;
  if (waiting && pendingBlockers({ blockedBy: ids }, byId).length === 0) {
    await startTicket(db, ticketId);
  }
  return { blockedBy: ids };
}
