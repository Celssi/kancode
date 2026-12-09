import type { DocumentReference } from 'firebase-admin/firestore';
import { dispatchQueuedRuns } from '../../shared/dispatch.ts';
import { transitionTicket } from '../../shared/flow.ts';
import { createRunnerStarter, runnerDeploymentEnv } from '../../shared/jobs.ts';
import type { Run, Ticket } from '../../shared/types.ts';
import { RUN_ID, db } from './config.ts';
import { EventLog } from './events.ts';
import type { RepoSession } from './repo.ts';
import type { AgentLimits } from './limits.ts';
import type { Env } from '../../shared/llm.ts';
import type { RunTotals } from './session.ts';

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
  };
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
  const live = effectiveMetrics(ctx);
  const now = Date.now();
  void ctx.runRef
    .update({
      costUsd: live.costUsd,
      turns: live.turns,
      inputTokens: live.inputTokens,
      outputTokens: live.outputTokens,
      heartbeatAt: now,
      metricsUpdatedAt: now,
    })
    .catch(error => console.error('Run progress sync failed', error));
}

/** Push current metrics to Firestore on a fixed interval while a run is active. */
export function startLiveProgressSync(
  ctx: RunContext,
  env: NodeJS.ProcessEnv = process.env
): () => void {
  const raw = env.KANCODE_LIVE_METRICS_INTERVAL_MS?.trim();
  const intervalMs = raw
    ? Math.max(15_000, Number(raw) || 0)
    : DEFAULT_LIVE_METRICS_MS;
  syncRunProgress(ctx);
  const id = setInterval(() => syncRunProgress(ctx), intervalMs);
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
    if (!ctx.wip) return;
    void ctx.wip.repo.saveWip(ctx.wip.ticket, 'Automaattinen välitallennus');
  }, intervalMs);
  return () => clearInterval(id);
}

/** Writes the run's final state with its cost and turns. */
export async function finishRun(ctx: RunContext, patch: Partial<Run>) {
  await ctx.log.flush();
  await ctx.runRef.update({
    ...patch,
    costUsd: ctx.totals.cost,
    turns: ctx.totals.turns,
    inputTokens: ctx.totals.inputTokens,
    outputTokens: ctx.totals.outputTokens,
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
  const env = runnerDeploymentEnv(process.env);
  await dispatchQueuedRuns(db, createRunnerStarter(env), env).catch(error =>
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
