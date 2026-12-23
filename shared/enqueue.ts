import type { Firestore } from 'firebase-admin/firestore';
import { HttpError } from './errors.ts';
import { docOf } from './firestore.ts';
import { runTargetFor } from './llm.ts';
import {
  APP_SETTINGS_PATH,
  runStillActive,
  type AppSettings,
  type Run,
  type RunKind,
  type Ticket,
  type TicketRisk,
} from './types.ts';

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
