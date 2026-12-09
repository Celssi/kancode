import type { Run, RunPhase, Ticket } from './types.ts';

export const PHASE_LABEL: Record<RunPhase, string> = {
  starting: 'Käynnistyy',
  cloning: 'Kloonaa repoa',
  setup: 'Asentaa riippuvuuksia',
  planning: 'Suunnittelee',
  implementing: 'Toteuttaa',
  verifying: 'Ajaa testejä',
  reviewing: 'Katselmoi',
  pushing: 'Avaa PR:ää',
  done: 'Valmis',
};

export type ActiveRunSlice = Pick<
  Run,
  'status' | 'phase' | 'activity' | 'summary'
>;

/** Short line for kanban cards and headers while a run is active. */
export function activeRunHeadline(
  run: ActiveRunSlice | null | undefined
): string | null {
  if (!run) return null;
  if (run.status === 'queued') return 'Jonossa';
  if (run.status !== 'running') return null;
  if (run.activity === 'risk_assessment') return 'Riskiarvioidaan';
  if (run.summary?.trim()) return run.summary.trim();
  return PHASE_LABEL[run.phase] ?? null;
}

/** Detail under the "Työn alla" progress step. */
export function workProgressDetail(
  ticket: Pick<Ticket, 'status'>,
  run: ActiveRunSlice | null | undefined
): string | null {
  if (ticket.status === 'needs_input') return 'Agentti kysyy';
  if (ticket.status === 'needs_approval') return 'Odottaa lupaa';
  if (ticket.status === 'todo') {
    if (run?.status === 'queued') return 'Jonossa käynnistykseen';
    return 'Jonossa agentille';
  }
  if (ticket.status !== 'in_progress') return null;
  if (run?.status === 'queued') return 'Jonossa käynnistykseen';
  if (run?.status === 'running') return activeRunHeadline(run);
  return 'Agentti työssä';
}
