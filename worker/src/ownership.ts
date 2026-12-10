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

/** Thrown when the run stopped being this runner's; nothing more is written. */
export class OwnershipLost extends Error {
  constructor() {
    super('Ajo ei ole enää tämän runnerin.');
    this.name = 'OwnershipLost';
  }
}

/** Aborts the agent conversations when the run is lost or terminated. */
export const runAbort = new AbortController();
