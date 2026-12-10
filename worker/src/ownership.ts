import { STALE_RUN_MS } from '../../shared/types.ts';

const DEFAULT_HEARTBEAT_MS = 60_000;
/** At most a third of the dead-run limit, so two missed beats are survived. */
const MAX_HEARTBEAT_MS = Math.floor(STALE_RUN_MS / 3);

/**
 * How often the runner writes its heartbeat (and live metrics). The timer
 * runs on the event loop, which stays free during long work: shell commands
 * are async child processes and the agent's tools run in the SDK's own
 * process. Pure.
 */
export function heartbeatIntervalMs(env: {
  KANCODE_LIVE_METRICS_INTERVAL_MS?: string;
}): number {
  const raw = env.KANCODE_LIVE_METRICS_INTERVAL_MS?.trim();
  if (!raw) return DEFAULT_HEARTBEAT_MS;
  return Math.min(MAX_HEARTBEAT_MS, Math.max(15_000, Number(raw) || 0));
}

/**
 * What a runner may still write. The run is its own while its status is
 * `running`: a cancel, the dead-run check or a newer run end that. The
 * ticket is its own only while it also points at this run. Pure.
 */
export function runOwnership(
  state: { runStatus: unknown; ticketCurrentRunId: unknown },
  runId: string
): { run: boolean; ticket: boolean } {
  const run = state.runStatus === 'running';
  return { run, ticket: run && state.ticketCurrentRunId === runId };
}

/**
 * What SIGTERM does, by the run's status: fail a running run, let a
 * finished one complete its follow-up work (CI evaluation), and just exit
 * when the run was cancelled or ended by someone else. Pure.
 */
export function terminateAction(
  status: unknown
): 'fail' | 'follow_up' | 'exit' {
  if (status === 'running') return 'fail';
  if (
    status === 'succeeded' ||
    status === 'needs_input' ||
    status === 'needs_approval'
  ) {
    return 'follow_up';
  }
  return 'exit';
}

/** Thrown when the run stopped being this runner's; nothing more is written. */
export class OwnershipLost extends Error {
  constructor() {
    super('Ajo ei ole enää tämän runnerin.');
    this.name = 'OwnershipLost';
  }
}

/** Aborts the agent conversations when the run is lost or terminated. */
export const runAbort = new AbortController();
