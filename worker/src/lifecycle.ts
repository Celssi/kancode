import type { DocumentReference } from 'firebase-admin/firestore';
import { dispatchQueuedRuns } from '../../shared/dispatch.ts';
import { transitionTicket } from '../../shared/flow.ts';
import { createRunnerStarter } from '../../shared/jobs.ts';
import type { Run, Ticket } from '../../shared/types.ts';
import { RUN_ID, db } from './config.ts';
import { EventLog } from './events.ts';
import type { RepoSession } from './repo.ts';
import type { RunTotals } from './session.ts';

/** Everything about the current run that the failure paths need. */
export interface RunContext {
  run: Run;
  runRef: DocumentReference;
  ticketRef: DocumentReference;
  log: EventLog;
  totals: RunTotals;
  /** Set once the repository is cloned, so unfinished work can be saved. */
  wip: { repo: RepoSession; ticket: Ticket } | null;
}

export function createContext(run: Run): RunContext {
  return {
    run,
    runRef: db.collection('runs').doc(run.id),
    ticketRef: db.collection('tickets').doc(run.ticketId),
    log: new EventLog(db, run.id),
    totals: { cost: 0, turns: 0 },
    wip: null,
  };
}

/** Writes the run's final state with its cost and turns. */
export async function finishRun(ctx: RunContext, patch: Partial<Run>) {
  await ctx.log.flush();
  await ctx.runRef.update({
    ...patch,
    costUsd: ctx.totals.cost,
    turns: ctx.totals.turns,
    finishedAt: Date.now(),
  });
}

/** Saves unfinished work, then marks the run and the ticket failed. */
export async function failRun(
  ctx: RunContext,
  options: { error: string; why: string; comment: string }
) {
  await ctx.wip?.repo.saveWip(ctx.wip.ticket, options.why);
  ctx.log.add('error', options.error);
  await finishRun(ctx, {
    status: 'failed',
    error: options.error.slice(0, 2000),
  });
  await transitionTicket(
    db,
    ctx.run.ticketId,
    { status: 'failed' },
    options.comment
  );
}

/**
 * Frees the ticket for the next run (unless a newer run already owns it)
 * and starts queued runs now that this one is done.
 */
export async function releaseTicket(ctx: RunContext) {
  await ctx.ticketRef
    .get()
    .then(snap =>
      snap.get('currentRunId') === RUN_ID
        ? ctx.ticketRef.update({ currentRunId: null })
        : undefined
    )
    .catch(error => console.error('Releasing the ticket failed', error));
  await dispatchQueuedRuns(db, createRunnerStarter(process.env)).catch(error =>
    console.error('Dispatch failed', error)
  );
}

/**
 * Cloud Run sends SIGTERM on timeout or cancel. Fail the run unless it
 * already finished (then the process just completes its follow-up work).
 */
export function failOnTerminate(ctx: RunContext) {
  process.once('SIGTERM', () => {
    void (async () => {
      try {
        const status = (await ctx.runRef.get()).get('status');
        if (status === 'succeeded' || status === 'needs_input') return;
        await failRun(ctx, {
          error: 'Ajo keskeytyi.',
          why: 'ajo keskeytyi',
          comment:
            'Ajo keskeytyi. Keskeneräinen työ on tallennettu haaraan, jos muutoksia ehti syntyä.',
        });
        await releaseTicket(ctx);
      } catch (error) {
        console.error('SIGTERM handler failed', error);
      }
      process.exit(1);
    })();
  });
}
