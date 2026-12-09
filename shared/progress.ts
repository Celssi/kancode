import { workProgressDetail, type ActiveRunSlice } from './runDisplay.ts';
import type { Ticket } from './types.ts';

/*
 * A ticket's way from the board to production as a row of steps, derived
 * from its status, PR and deploy. Pure, so the UI only draws it.
 */

export type ProgressStepId = 'planned' | 'work' | 'pr' | 'merged' | 'deploy';

/** done = passed, current = here now, failed = stopped here, skipped = no data. */
export type ProgressStepState =
  'done' | 'current' | 'failed' | 'upcoming' | 'skipped';

export interface ProgressStep {
  id: ProgressStepId;
  label: string;
  state: ProgressStepState;
  /** A short note on the step (e.g. "CI käynnissä"); null for none. */
  detail: string | null;
  /** When the step was reached or finished, when known. */
  at: number | null;
}

const LABEL: Record<ProgressStepId, string> = {
  planned: 'Suunniteltu',
  work: 'Työn alla',
  pr: 'PR & CI',
  merged: 'Mergetty',
  deploy: 'Deploy',
};

const ORDER: ProgressStepId[] = ['planned', 'work', 'pr', 'merged', 'deploy'];

type ProgressInput = Pick<
  Ticket,
  'status' | 'prNumber' | 'ciState' | 'deploy' | 'createdAt'
> & {
  /** Live run for in-progress detail (phase, risk assessment, agent note). */
  activeRun?: ActiveRunSlice | null;
};

function at(id: ProgressStepId): number {
  return ORDER.indexOf(id);
}

/** Where the ticket is now, and whether it stopped there. */
function position(ticket: ProgressInput): {
  index: number;
  failed: boolean;
  finished: boolean;
} {
  switch (ticket.status) {
    case 'backlog':
      return { index: at('planned'), failed: false, finished: false };
    case 'todo':
      return {
        index: at(ticket.activeRun ? 'work' : 'planned'),
        failed: false,
        finished: false,
      };
    case 'in_progress':
    case 'needs_input':
    case 'needs_approval':
      return { index: at('work'), failed: false, finished: false };
    case 'review':
      return { index: at('pr'), failed: false, finished: false };
    case 'failed':
      return {
        index: ticket.prNumber ? at('pr') : at('work'),
        failed: true,
        finished: false,
      };
    case 'done': {
      const deploy = ticket.deploy;
      if (!deploy) {
        return { index: at('merged'), failed: false, finished: true };
      }
      return {
        index: at('deploy'),
        failed: deploy.state === 'failure',
        finished: deploy.state === 'success',
      };
    }
  }
}

const CI_DETAIL: Record<Ticket['ciState'], string | null> = {
  none: null,
  pending: 'CI käynnissä',
  success: 'CI ok',
  failure: 'CI epäonnistui',
};

const DEPLOY_DETAIL = {
  pending: 'Käynnissä',
  success: 'Valmis',
  failure: 'Epäonnistui',
} as const;

function detailFor(
  id: ProgressStepId,
  ticket: ProgressInput,
  state: ProgressStepState
): string | null {
  if (id === 'work' && state === 'current') {
    return workProgressDetail(ticket, ticket.activeRun ?? null);
  }
  if (
    id === 'pr' &&
    ticket.prNumber &&
    (state === 'current' || state === 'failed')
  ) {
    return CI_DETAIL[ticket.ciState];
  }
  if (id === 'deploy') {
    if (ticket.deploy && ticket.status === 'done') {
      return DEPLOY_DETAIL[ticket.deploy.state];
    }
    if (state === 'skipped') return 'Ei tietoa';
  }
  return null;
}

function timeFor(id: ProgressStepId, ticket: ProgressInput): number | null {
  if (id === 'planned') return ticket.createdAt;
  if (ticket.status !== 'done') return null;
  if (id === 'merged') return ticket.deploy?.mergedAt ?? null;
  if (id === 'deploy') return ticket.deploy?.finishedAt ?? null;
  return null;
}

/** The ticket's steps from planning to deploy. Pure. */
export function ticketProgress(ticket: ProgressInput): ProgressStep[] {
  const { index, failed, finished } = position(ticket);
  return ORDER.map((id, i) => {
    let state: ProgressStepState;
    if (i < index || (i === index && finished)) state = 'done';
    else if (i === index) state = failed ? 'failed' : 'current';
    else state = 'upcoming';
    // Done without a recorded deploy (merged before tracking, or moved by
    // hand): Kancode cannot tell whether it was deployed.
    if (id === 'deploy' && ticket.status === 'done' && !ticket.deploy) {
      state = 'skipped';
    }
    return {
      id,
      label: LABEL[id],
      state,
      detail: detailFor(id, ticket, state),
      at: state === 'upcoming' ? null : timeFor(id, ticket),
    };
  });
}
