import type { DocumentReference } from 'firebase-admin/firestore';
import { dispatchQueuedRuns } from '../../shared/dispatch.ts';
import { afterTransition } from '../../shared/flow.ts';
import { createRunnerStarter, runnerDeploymentEnv } from '../../shared/jobs.ts';
import type { Run, Ticket } from '../../shared/types.ts';
import { RUN_ID, db } from './config.ts';
import { EventLog } from './events.ts';
import type { RepoSession } from './repo.ts';
import type { AgentLimits } from './limits.ts';
import type { Env } from '../../shared/llm.ts';
import type { RunTotals } from './session.ts';
import {
  OwnershipLost,
  runAbort,
  runOwnership,
  terminateAction,
} from './ownership.ts';

const DEFAULT_WIP_CHECKPOINT_MS = 10 * 60 * 1000;
/** Locally the checkout is kept, so a crash loses less; push less often. */
const LOCAL_WIP_CHECKPOINT_MS = 20 * 60 * 1000;

/** Interval of the automatic WIP push. Pure. */
export function wipCheckpointMs(env: Env): number {
  const raw = env.KANCODE_WIP_CHECKPOINT_MS?.trim();
  if (raw) return Math.max(60_000, Number.parseInt(raw, 10) || 0);
  return env.KANCODE_RUNNER_EXECUTOR === 'local'
    ? LOCAL_WIP_CHECKPOINT_MS
    : DEFAULT_WIP_CHECKPOINT_MS;
}

/** Snapshot of the in-flight agent query (stream), not yet added to totals. */
export interface InFlightMetrics {
  inputTokens: number;
  outputTokens: number;
  turns?: number;
  costUsd?: number;
}

/** Everything about the current run that the failure paths need. */
export interface RunContext {
  run: Run;
  runRef: DocumentReference;
  ticketRef: DocumentReference;
  log: EventLog;
  totals: RunTotals;
  /** Tokens/cost from the current SDK stream, merged into Firestore until the query ends. */
  inFlight: InFlightMetrics | null;
  /** Set once the repository is cloned, so unfinished work can be saved. */
  wip: { repo: RepoSession; ticket: Ticket } | null;
  /** Set once the project is loaded; used for Ollama recovery. */
  limits: AgentLimits | null;
  /** The run stopped being this runner's (cancelled, failed as dead). */
  lost: boolean;
  /** The run's final state is being written; the heartbeat stops. */
  finishing: boolean;
}

export function createContext(run: Run): RunContext {
  return {
    run,
    runRef: db.collection('runs').doc(run.id),
    ticketRef: db.collection('tickets').doc(run.ticketId),
    log: new EventLog(db, run.id),
    totals: { cost: 0, turns: 0, inputTokens: 0, outputTokens: 0 },
    inFlight: null,
    wip: null,
    limits: null,
    lost: false,
    finishing: false,
  };
}

/**
 * Writes the run and/or its ticket only while this runner owns them
 * (`runOwnership`), in one transaction. Returns what it owned. The ticket
 * patch gets `updatedAt`.
 */
export function writeOwned(
  ctx: RunContext,
  patch: { run?: Record<string, unknown>; ticket?: Record<string, unknown> }
): Promise<{ run: boolean; ticket: boolean }> {
  return db.runTransaction(async tx => {
    const [runSnap, ticketSnap] = await Promise.all([
      tx.get(ctx.runRef),
      tx.get(ctx.ticketRef),
    ]);
    const owns = runOwnership(
      {
        runStatus: runSnap.get('status'),
        ticketCurrentRunId: ticketSnap.get('currentRunId'),
      },
      RUN_ID
    );
    if (owns.run && patch.run) tx.update(ctx.runRef, patch.run);
    if (owns.ticket && patch.ticket) {
      tx.update(ctx.ticketRef, { ...patch.ticket, updatedAt: Date.now() });
    }
    return owns;
  });
}

/**
 * The run is no longer this runner's: stop the agent and exit without
 * touching the ticket. Whoever ended the run already moved it.
 */
export function abandonRun(ctx: RunContext) {
  if (ctx.lost) return;
  ctx.lost = true;
  console.error(`Run ${RUN_ID} is no longer ours; stopping.`);
  runAbort.abort();
  ctx.log.add(
    'error',
    'Ajo peruttiin tai merkittiin pysähtyneeksi; lopetetaan.'
  );
  void ctx.log.flush().finally(() => process.exit(1));
}

/** Confirms at start that the dispatcher's claim still holds. */
export async function confirmRunning(ctx: RunContext) {
  const owns = await writeOwned(ctx, { run: { heartbeatAt: Date.now() } });
  if (!owns.run) {
    ctx.lost = true;
    throw new OwnershipLost();
  }
}

/**
 * Updates the run's own ticket while the run owns it, then comments and
 * notifies like `transitionTicket`. Throws `OwnershipLost` otherwise.
 */
export async function transitionOwnTicket(
  ctx: RunContext,
  patch: Partial<Omit<Ticket, 'id'>>,
  comment?: string
) {
  const owns = await writeOwned(ctx, { ticket: patch });
  if (!owns.ticket) {
    ctx.lost = true;
    throw new OwnershipLost();
  }
  await afterTransition(db, ctx.run.ticketId, patch, comment);
}

const DEFAULT_LIVE_METRICS_MS = 60_000;

function effectiveMetrics(ctx: RunContext) {
  const inflight = ctx.inFlight;
  return {
    costUsd: inflight?.costUsd ?? ctx.totals.cost,
    turns: inflight?.turns ?? ctx.totals.turns,
    inputTokens: ctx.totals.inputTokens + (inflight?.inputTokens ?? 0),
    outputTokens: ctx.totals.outputTokens + (inflight?.outputTokens ?? 0),
  };
}

/** Pushes live cost, turns and token totals to Firestore for the dashboard. */
export function syncRunProgress(ctx: RunContext) {
  if (ctx.lost || ctx.finishing) return;
  const now = Date.now();
  void ctx.runRef
    .update({
      ...effectiveMetrics(ctx),
      heartbeatAt: now,
      metricsUpdatedAt: now,
    })
    .catch(error => console.error('Run progress sync failed', error));
}

/**
 * The heartbeat: metrics are written only while the run is still ours, and
 * a lost run stops the runner.
 */
async function heartbeat(ctx: RunContext) {
  if (ctx.lost || ctx.finishing) return;
  const now = Date.now();
  const owns = await writeOwned(ctx, {
    run: { ...effectiveMetrics(ctx), heartbeatAt: now, metricsUpdatedAt: now },
  });
  // The run's own final write also ends 'running'; only others' count.
  if (!owns.run && !ctx.finishing) abandonRun(ctx);
}

/** The heartbeat stays well under the dead-run limit, whatever the env says. */
const MAX_LIVE_METRICS_MS = 5 * 60_000;

/** Push current metrics to Firestore on a fixed interval while a run is active. */
export function startLiveProgressSync(
  ctx: RunContext,
  env: NodeJS.ProcessEnv = process.env
): () => void {
  const raw = env.KANCODE_LIVE_METRICS_INTERVAL_MS?.trim();
  const intervalMs = raw
    ? Math.min(MAX_LIVE_METRICS_MS, Math.max(15_000, Number(raw) || 0))
    : DEFAULT_LIVE_METRICS_MS;
  const beat = () =>
    void heartbeat(ctx).catch(error =>
      console.error('Run heartbeat failed', error)
    );
  beat();
  const id = setInterval(beat, intervalMs);
  return () => clearInterval(id);
}

/**
 * Periodically commits and pushes the working tree so a crash or flake does
 * not lose uncommitted agent edits (agent normally commits only at the end).
 */
export function startWipCheckpoint(
  ctx: RunContext,
  env: Env = process.env as Env
): () => void {
  const intervalMs = wipCheckpointMs(env);
  if (!Number.isFinite(intervalMs) || intervalMs <= 0) return () => {};
  const id = setInterval(() => {
    if (!ctx.wip || ctx.lost) return;
    void ctx.wip.repo.saveWip(ctx.wip.ticket, 'Automaattinen välitallennus');
  }, intervalMs);
  return () => clearInterval(id);
}

function finalPatch(ctx: RunContext, patch: Partial<Run>) {
  return {
    ...patch,
    costUsd: ctx.totals.cost,
    turns: ctx.totals.turns,
    inputTokens: ctx.totals.inputTokens,
    outputTokens: ctx.totals.outputTokens,
    finishedAt: Date.now(),
  };
}

/**
 * Writes the run's final state with its cost and turns, only while the run
 * is still ours. Returns false (and marks the run lost) otherwise.
 */
export async function finishRun(
  ctx: RunContext,
  patch: Partial<Run>
): Promise<boolean> {
  await ctx.log.flush();
  ctx.finishing = true;
  const owns = await writeOwned(ctx, { run: finalPatch(ctx, patch) });
  if (!owns.run) ctx.lost = true;
  return owns.run;
}

/**
 * Marks the run failed and, if it still owns it, the ticket, in one
 * transaction, and saves unfinished work: first by default, after the
 * status with `statusFirst` (SIGTERM leaves only seconds). A lost run, or
 * one already being finished, writes nothing.
 */
export async function failRun(
  ctx: RunContext,
  options: {
    error: string;
    why: string;
    comment: string;
    statusFirst?: boolean;
  }
) {
  if (ctx.lost || ctx.finishing) return;
  ctx.finishing = true;
  if (!options.statusFirst) {
    await ctx.wip?.repo.saveWip(ctx.wip.ticket, options.why);
  }
  ctx.log.add('error', options.error);
  await ctx.log.flush();
  const ticketPatch = { status: 'failed' as const };
  const owns = await writeOwned(ctx, {
    run: finalPatch(ctx, {
      status: 'failed',
      error: options.error.slice(0, 2000),
    }),
    ticket: ticketPatch,
  });
  if (!owns.run) {
    ctx.lost = true;
    return;
  }
  if (options.statusFirst) {
    await ctx.wip?.repo.saveWip(ctx.wip.ticket, options.why);
  }
  if (owns.ticket) {
    await afterTransition(db, ctx.run.ticketId, ticketPatch, options.comment);
  }
}

/**
 * Frees the ticket for the next run (unless a newer run already owns it)
 * and starts queued runs now that this one is done. A lost run leaves the
 * ticket alone.
 */
export async function releaseTicket(ctx: RunContext) {
  if (!ctx.lost) {
    await db
      .runTransaction(async tx => {
        const snap = await tx.get(ctx.ticketRef);
        if (snap.get('currentRunId') !== RUN_ID) return;
        tx.update(ctx.ticketRef, { currentRunId: null });
      })
      .catch(error => console.error('Releasing the ticket failed', error));
  }
  const env = runnerDeploymentEnv(process.env);
  await dispatchQueuedRuns(db, createRunnerStarter(env), env).catch(error =>
    console.error('Dispatch failed', error)
  );
}

/**
 * Cloud Run sends SIGTERM on timeout or cancel, and kills the process 10
 * seconds later. A running run is failed, status first and the WIP push
 * after it. A finished run completes its follow-up work. A cancelled or
 * otherwise ended run is not ours: exit without touching the ticket.
 */
export function failOnTerminate(ctx: RunContext) {
  process.once('SIGTERM', () => {
    void (async () => {
      try {
        const action = terminateAction((await ctx.runRef.get()).get('status'));
        if (action === 'follow_up') return;
        runAbort.abort();
        if (action === 'exit') {
          ctx.lost = true;
        } else {
          await failRun(ctx, {
            error: 'Ajo keskeytyi.',
            why: 'ajo keskeytyi',
            comment:
              'Ajo keskeytyi. Keskeneräinen työ on tallennettu haaraan, jos muutoksia ehti syntyä.',
            statusFirst: true,
          });
          await releaseTicket(ctx);
        }
      } catch (error) {
        console.error('SIGTERM handler failed', error);
      }
      process.exit(1);
    })();
  });
}
