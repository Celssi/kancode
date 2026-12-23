'use client';

import { Button, HStack, IconButton } from '@chakra-ui/react';
import {
  LuGitMerge,
  LuPencil,
  LuPlay,
  LuRotateCcw,
  LuSquare,
} from 'react-icons/lu';
import type { Project, Ticket } from '@shared/types';
import { SplitTicketDialog } from '@/components/SplitTicketDialog';
import { isQueued } from '@/lib/board';
import { api } from '@/lib/apiClient';
import { toaster } from '@/components/ui/toaster-instance';
import { MoreMenu } from './MoreMenu';
import {
  CONTINUE_STATUSES,
  RERUN_STATUSES,
  STARTABLE_STATUSES,
  moveTicket,
  ticketHasContinuableWork,
  ticketIsSplitParent,
  useTicketAction,
} from './runTicketAction';
import { useSplit } from './useSplit';

/** "Continue" (keeps branch and risk) and "start" / "start over". */
function StartButtons({
  ticket,
  action,
  run,
}: {
  ticket: Ticket;
  action: string | null;
  run: ReturnType<typeof useTicketAction>['run'];
}) {
  const canStart =
    !ticketIsSplitParent(ticket) &&
    !isQueued(ticket) &&
    STARTABLE_STATUSES.includes(ticket.status);
  if (!canStart) return null;
  const canContinue =
    CONTINUE_STATUSES.includes(ticket.status) &&
    ticketHasContinuableWork(ticket);
  const startLabel = canContinue
    ? 'Aloita alusta'
    : RERUN_STATUSES.includes(ticket.status)
      ? 'Aja agentti uudelleen'
      : 'Käynnistä agentti';
  return (
    <>
      {canContinue ? (
        <Button
          flex={{ base: 1, md: 'initial' }}
          colorPalette="purple"
          loading={action === 'continue'}
          onClick={() =>
            run('continue', async () => {
              const { runId } = await api<{ runId: string | null }>(
                `/api/tickets/${ticket.id}/continue`,
                {}
              );
              toaster.success({
                title: runId ? 'Jatko lisätty jonoon' : 'Odottaa riippuvuuksia',
              });
            })
          }
        >
          <LuPlay />
          Jatka agentti
        </Button>
      ) : null}
      <Button
        flex={{ base: 1, md: 'initial' }}
        colorPalette={canContinue ? undefined : 'purple'}
        variant={canContinue ? 'outline' : 'solid'}
        loading={action === 'start'}
        onClick={() => moveTicket(run, ticket, 'todo')}
      >
        {canContinue ? <LuRotateCcw /> : <LuPlay />}
        {startLabel}
      </Button>
    </>
  );
}

/** Start / stop / merge / edit buttons and the "…" menu. */
export function TicketActions({
  ticket,
  projects,
  editing,
  onEdit,
  onClose,
}: {
  ticket: Ticket;
  projects: Project[];
  editing: boolean;
  onEdit: () => void;
  onClose: () => void;
}) {
  const { action, run } = useTicketAction();
  const split = useSplit(ticket.id);
  const queued = isQueued(ticket);
  const active = ticket.status === 'in_progress' || queued;
  const canStop =
    active ||
    ticket.status === 'needs_input' ||
    ticket.status === 'needs_approval';
  const canMerge = ticket.status === 'review' && Boolean(ticket.prNumber);

  return (
    <HStack gap={2} mb={4}>
      <StartButtons ticket={ticket} action={action} run={run} />
      {canStop ? (
        <Button
          flex={{ base: 1, md: 'initial' }}
          variant="outline"
          loading={action === 'cancel'}
          onClick={() =>
            run('cancel', () => api(`/api/tickets/${ticket.id}/cancel`, {}))
          }
        >
          <LuSquare /> Pysäytä agentti
        </Button>
      ) : null}
      {canMerge ? (
        <Button
          flex={{ base: 1, md: 'initial' }}
          variant="outline"
          colorPalette="green"
          loading={action === 'merge'}
          onClick={() =>
            run(
              'merge',
              () => api(`/api/tickets/${ticket.id}/merge`, {}),
              'Mergetty'
            )
          }
        >
          <LuGitMerge /> Merge
        </Button>
      ) : null}
      {!editing && !active ? (
        <IconButton aria-label="Muokkaa" variant="outline" onClick={onEdit}>
          <LuPencil />
        </IconButton>
      ) : null}
      <MoreMenu
        ticket={ticket}
        projects={projects}
        active={active}
        run={run}
        onClose={onClose}
        onSplit={split.start}
      />
      <SplitTicketDialog
        key={split.key}
        ticket={ticket}
        open={split.open}
        drafts={split.drafts}
        onClose={split.close}
      />
    </HStack>
  );
}
