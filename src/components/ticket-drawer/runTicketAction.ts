'use client';

import { useState } from 'react';
import type { Ticket } from '@shared/types';
import { api } from '@/lib/apiClient';
import { toaster } from '@/components/ui/toaster-instance';
import { showError } from '@/lib/notify';

/** Runs a ticket action, tracking which one is busy and toasting errors. */
export function useTicketAction() {
  const [action, setAction] = useState<string | null>(null);
  const run = async (
    name: string,
    fn: () => Promise<unknown>,
    success?: string
  ) => {
    setAction(name);
    try {
      await fn();
      if (success) toaster.success({ title: success });
    } catch (error) {
      showError('Toiminto epäonnistui', error);
    } finally {
      setAction(null);
    }
  };
  return { action, run };
}

export type TicketAction = ReturnType<typeof useTicketAction>['run'];

export const RERUN_STATUSES: Ticket['status'][] = ['failed', 'review', 'done'];
export const STARTABLE_STATUSES: Ticket['status'][] = [
  'backlog',
  'todo',
  ...RERUN_STATUSES,
];
export const CONTINUE_STATUSES: Ticket['status'][] = [
  'backlog',
  'todo',
  'failed',
];

/** Prior work exists: continuation should not wipe branch or retries. */
export function ticketHasContinuableWork(ticket: Ticket): boolean {
  return Boolean(
    ticket.branch ||
    (ticket.attempts ?? 0) > 0 ||
    (ticket.ollamaAutoRetries ?? 0) > 0 ||
    ticket.risk
  );
}

export function ticketIsSplitParent(ticket: Ticket): boolean {
  return (ticket.splitIntoTicketIds?.length ?? 0) > 0;
}

/** Moves a ticket to a column; Todo queues the agent. */
export function moveTicket(
  run: TicketAction,
  ticket: Ticket,
  status: 'backlog' | 'todo' | 'done'
) {
  if (status === 'todo') {
    void run('start', async () => {
      const { runId } = await api<{ runId: string | null }>(
        `/api/tickets/${ticket.id}/start`,
        {}
      );
      toaster.success({
        title: runId ? 'Lisätty agentin jonoon' : 'Odottaa riippuvuuksia',
      });
    });
  } else {
    void run('move', () => api(`/api/tickets/${ticket.id}/status`, { status }));
  }
}
