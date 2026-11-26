import type { Ticket, TicketStatus } from '@shared/types';

export interface ColumnDef {
  id: 'backlog' | 'todo' | 'agent' | 'review' | 'done';
  title: string;
  /** Statuses shown in this column. */
  statuses: TicketStatus[];
  /** Status a ticket gets when dropped here; null = starts the agent. */
  dropStatus: TicketStatus | null;
}

export const COLUMNS: ColumnDef[] = [
  { id: 'backlog', title: 'Backlog', statuses: ['backlog'], dropStatus: 'backlog' },
  { id: 'todo', title: 'Todo', statuses: ['todo', 'failed'], dropStatus: 'todo' },
  {
    id: 'agent',
    title: 'Agentti työssä',
    statuses: ['in_progress', 'needs_input'],
    dropStatus: null,
  },
  { id: 'review', title: 'Review', statuses: ['review'], dropStatus: 'review' },
  { id: 'done', title: 'Valmis', statuses: ['done'], dropStatus: 'done' },
];

export function columnOf(status: TicketStatus): ColumnDef {
  return COLUMNS.find(c => c.statuses.includes(status)) ?? COLUMNS[0];
}

const PRIORITY_RANK = { high: 0, normal: 1, low: 2 } as const;

export function sortTickets(tickets: Ticket[], column: ColumnDef['id']) {
  return [...tickets].sort((a, b) => {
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
  review: 'Review',
  done: 'Valmis',
  failed: 'Epäonnistui',
};

export const STATUS_COLOR: Record<TicketStatus, string> = {
  backlog: 'gray',
  todo: 'gray',
  in_progress: 'blue',
  needs_input: 'orange',
  review: 'purple',
  done: 'green',
  failed: 'red',
};

/** Whether the user may drop a ticket into a column by hand. */
export function canDrop(ticket: Ticket, target: ColumnDef): boolean {
  const from = columnOf(ticket.status);
  if (from.id === target.id) return false;
  if (from.id === 'agent') return false; // cancel from the ticket view instead
  if (target.id === 'review') return false; // only the agent opens PRs
  if (target.id === 'agent') return from.id === 'todo' || from.id === 'backlog';
  return true;
}
