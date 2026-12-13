import type {
  Priority,
  RiskLevel,
  RiskThreshold,
  Run,
  RunKind,
  Ticket,
  TicketStatus,
} from '@shared/types';

// Relative, so node --test can run this file without the path alias.
export { RISK_LABEL } from '../../shared/types.ts';
import { isWaiting } from '../../shared/dependencies.ts';
import { testGateHoldsMerge } from '../../shared/testGate.ts';

export const RISK_COLOR: Record<RiskLevel, string> = {
  low: 'green',
  medium: 'yellow',
  high: 'orange',
  critical: 'red',
};

/** The project setting's choices, in the order shown. */
export const RISK_THRESHOLD_OPTIONS: { value: RiskThreshold; label: string }[] =
  [
    { value: 'off', label: 'Pois päältä' },
    { value: 'low', label: 'Kysy aina' },
    { value: 'medium', label: 'Kohtalaisesta riskistä alkaen' },
    { value: 'high', label: 'Korkeasta riskistä alkaen (oletus)' },
    { value: 'critical', label: 'Vain kriittisestä riskistä' },
  ];

export const RUN_KIND_LABEL: Record<RunKind, string> = {
  implement: 'Toteutus',
  fix_ci: 'CI-korjaus',
  resume: 'Jatko',
  address_review: 'Katselmointikorjaus',
  resolve_conflicts: 'Konfliktien ratkaisu',
};

export { PHASE_LABEL } from '../../shared/runDisplay.ts';

export const PRIORITY_LABEL: Record<Priority, string> = {
  high: 'Kiireellinen',
  normal: 'Normaali',
  low: 'Matala',
};

export interface ColumnDef {
  id: 'backlog' | 'todo' | 'agent' | 'review' | 'done';
  title: string;
  /** Statuses shown in this column. */
  statuses: TicketStatus[];
  /** Status a ticket gets when dropped here; null = queues an agent run. */
  dropStatus: TicketStatus | null;
  /** Accent colour palette for the column marker. */
  color: string;
}

const BACKLOG: ColumnDef = {
  id: 'backlog',
  title: 'Backlog',
  statuses: ['backlog'],
  dropStatus: 'backlog',
  color: 'gray',
};

export const COLUMNS: ColumnDef[] = [
  BACKLOG,
  {
    id: 'todo',
    title: 'Todo',
    statuses: ['todo'],
    dropStatus: null,
    color: 'cyan',
  },
  {
    id: 'agent',
    title: 'Työn alla',
    statuses: ['in_progress', 'needs_input', 'needs_approval', 'failed'],
    dropStatus: 'in_progress',
    color: 'blue',
  },
  {
    id: 'review',
    title: 'Review',
    statuses: ['review'],
    dropStatus: 'review',
    color: 'purple',
  },
  {
    id: 'done',
    title: 'Valmis',
    statuses: ['done'],
    dropStatus: 'done',
    color: 'green',
  },
];

export function columnOf(status: TicketStatus): ColumnDef {
  return COLUMNS.find(c => c.statuses.includes(status)) ?? BACKLOG;
}

const PRIORITY_RANK = { high: 0, normal: 1, low: 2 } as const;

export function sortTickets(tickets: Ticket[], column: ColumnDef['id']) {
  return tickets.toSorted((a, b) => {
    if (column === 'done') return b.updatedAt - a.updatedAt;
    const p = PRIORITY_RANK[a.priority] - PRIORITY_RANK[b.priority];
    return p !== 0 ? p : a.order - b.order;
  });
}

export const STATUS_LABEL: Record<TicketStatus, string> = {
  backlog: 'Backlog',
  todo: 'Todo',
  in_progress: 'Työn alla',
  needs_input: 'Odottaa vastaustasi',
  needs_approval: 'Odottaa lupaa',
  review: 'Review',
  done: 'Valmis',
  failed: 'Epäonnistui',
};

export const STATUS_COLOR: Record<TicketStatus, string> = {
  backlog: 'gray',
  todo: 'gray',
  in_progress: 'blue',
  needs_input: 'orange',
  needs_approval: 'orange',
  review: 'purple',
  done: 'green',
  failed: 'red',
};

/** A finished or active run's outcome, worded as history. */
export const RUN_STATUS_LABEL: Record<Run['status'], string> = {
  queued: 'Jonossa',
  running: 'Käynnissä',
  succeeded: 'Onnistui',
  needs_input: 'Kysyi',
  needs_approval: 'Odotti lupaa',
  failed: 'Epäonnistui',
};

export const RUN_STATUS_COLOR: Record<Run['status'], string> = {
  queued: 'gray',
  running: 'blue',
  succeeded: 'green',
  needs_input: 'orange',
  needs_approval: 'orange',
  failed: 'red',
};

/** Whether a ticket has a queued or running agent run. */
export function isQueued(ticket: Ticket): boolean {
  return ticket.status === 'todo' && ticket.currentRunId !== null;
}

/**
 * The test-gate warning is shown until the ticket is done. A hold with no
 * files or skips is not one.
 */
export function testGateVisible(
  ticket: Pick<Ticket, 'status' | 'testGateHold'>
): boolean {
  return ticket.status !== 'done' && testGateHoldsMerge(ticket.testGateHold);
}

/**
 * Whether the card shows any badge under the title. Without one, the age
 * sits beside the title so the title stays vertically centred on the card.
 */
export function hasCardBadges(ticket: Ticket): boolean {
  if (isQueued(ticket) || isWaiting(ticket)) return true;
  if (
    ticket.status === 'in_progress' ||
    ticket.status === 'needs_input' ||
    ticket.status === 'needs_approval' ||
    ticket.status === 'failed'
  ) {
    return true;
  }
  if (
    ticket.splitFromTicketId ||
    (ticket.splitIntoTicketIds?.length ?? 0) > 0
  ) {
    return true;
  }
  if (ticket.prNumber) return true;
  if (ticket.status === 'done' && ticket.deploy) return true;
  const risk = ticket.risk?.level;
  if ((risk === 'high' || risk === 'critical') && ticket.status !== 'done') {
    return true;
  }
  if (ticket.status === 'review' && ticket.review?.blocking) return true;
  if (testGateVisible(ticket)) return true;
  if ((ticket.attachments?.length ?? 0) > 0) return true;
  return (ticket.referenceRepos?.length ?? 0) > 0;
}

/**
 * Whether the user may drop a ticket into a column by hand. With
 * `projectIds`, the tickets shown on the board (e.g. the all projects
 * board), a ticket may only be dragged while its own project is on the
 * board, so a drag never moves a ticket between projects.
 */
export function canDrop(
  ticket: Ticket,
  target: ColumnDef,
  projectIds?: ReadonlySet<string>
): boolean {
  if (projectIds && !projectIds.has(ticket.projectId)) {
    return false;
  }
  const from = columnOf(ticket.status);
  if (from.id === target.id) return false;
  // Only Kancode moves tickets into In progress and Review.
  if (target.id === 'agent' || target.id === 'review') return false;
  // An active run is stopped from the ticket view, not by dragging.
  if (
    ticket.status === 'in_progress' ||
    ticket.status === 'needs_input' ||
    ticket.status === 'needs_approval'
  ) {
    return false;
  }
  if (isQueued(ticket)) return false;
  return true;
}

/** Every date is shown in Finnish time, so server and browser agree. */
const TIME_ZONE = 'Europe/Helsinki';

/** Date and time, e.g. 27.11.2026 klo 14.05. */
export function formatDateTime(ts: number): string {
  return new Date(ts).toLocaleString('fi-FI', { timeZone: TIME_ZONE });
}

/** A compact date and time without the year, e.g. 27.11. klo 14.05. */
export function formatShortDateTime(ts: number): string {
  return new Date(ts).toLocaleString('fi-FI', {
    timeZone: TIME_ZONE,
    day: 'numeric',
    month: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

/** "3 min sitten" style relative time in Finnish. */
export function timeAgo(ts: number, now = Date.now()): string {
  const s = Math.max(0, Math.round((now - ts) / 1000));
  if (s < 60) return 'juuri nyt';
  const m = Math.round(s / 60);
  if (m < 60) return `${m} min sitten`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h} h sitten`;
  const d = Math.round(h / 24);
  if (d < 7) return `${d} pv sitten`;
  return new Date(ts).toLocaleDateString('fi-FI', {
    day: 'numeric',
    month: 'numeric',
    timeZone: TIME_ZONE,
  });
}

export interface TicketFilter {
  /** Free text matched against title and description. */
  query: string;
  /** Empty = every priority. */
  priorities: Priority[];
}

export const NO_FILTER: TicketFilter = { query: '', priorities: [] };

export function isFiltering(filter: TicketFilter): boolean {
  return filter.query.trim() !== '' || filter.priorities.length > 0;
}

/** Lower case without diacritics, so "aho" finds "Ähö". */
function fold(text: string): string {
  return text.normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase();
}

/** Tickets matching the search text (every word) and the chosen priorities. */
export function filterTickets(
  tickets: Ticket[],
  filter: TicketFilter
): Ticket[] {
  const words = fold(filter.query).split(/\s+/).filter(Boolean);
  const priorities = new Set(filter.priorities);
  return tickets.filter(ticket => {
    if (priorities.size > 0 && !priorities.has(ticket.priority)) return false;
    if (words.length === 0) return true;
    const text = fold(`${ticket.title} ${ticket.description}`);
    return words.every(word => text.includes(word));
  });
}

/** Backlog tickets per project id; projects without any are left out. */
export function countBacklog(tickets: Ticket[]): Map<string, number> {
  const counts = new Map<string, number>();
  for (const ticket of tickets) {
    if (ticket.status !== 'backlog') continue;
    counts.set(ticket.projectId, (counts.get(ticket.projectId) ?? 0) + 1);
  }
  return counts;
}

/**
 * The repository name with its backlog count, e.g. "Celssi/kancode (5)".
 * Without counts (still loading) just the name.
 */
export function repoLabel(
  repoFullName: string,
  projectId: string,
  counts: Map<string, number> | null
): string {
  if (!counts) return repoFullName;
  return `${repoFullName} (${counts.get(projectId) ?? 0})`;
}
