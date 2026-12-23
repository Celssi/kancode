'use client';

import { useState } from 'react';
import { Drawer, Stack, Text } from '@chakra-ui/react';
import type { Project, Ticket } from '@shared/types';
import { isQueued, timeAgo } from '@/lib/board';
import { useRun } from '@/lib/firestore';
import { TicketProgress } from '@/components/TicketProgress';
import { TicketActiveRunBanner } from '@/components/TicketActiveRunBanner';
import { TicketMeta } from './TicketMeta';
import { TicketActions } from './TicketActions';
import { TicketTabs } from './TicketTabs';

export function TicketDrawerBody({
  ticket,
  project,
  projects,
  onOpenTicket,
  onClose,
}: {
  ticket: Ticket;
  project: Project | null;
  projects: Project[];
  onOpenTicket: (ticketId: string) => void;
  onClose: () => void;
}) {
  const [editing, setEditing] = useState(false);
  const [tab, setTab] = useState(() =>
    ticket.status === 'needs_input' ? 'comments' : 'details'
  );
  const run = useRun(ticket.currentRunId);

  return (
    <>
      <Drawer.Header pr={12}>
        <Stack gap={2}>
          <TicketMeta ticket={ticket} queued={isQueued(ticket)} />
          <Drawer.Title fontSize="lg" lineHeight="1.35">
            {ticket.title}
          </Drawer.Title>
          <Text fontSize="xs" color="fg.muted">
            Luotu {timeAgo(ticket.createdAt)} · päivitetty{' '}
            {timeAgo(ticket.updatedAt)}
          </Text>
        </Stack>
      </Drawer.Header>
      <Drawer.Body>
        <TicketActions
          ticket={ticket}
          projects={projects}
          editing={editing}
          onEdit={() => setEditing(true)}
          onClose={onClose}
        />
        <TicketActiveRunBanner
          ticket={ticket}
          run={run}
          onOpenLog={() => setTab('runs')}
        />
        <TicketProgress ticket={ticket} activeRun={run} />
        <TicketTabs
          ticket={ticket}
          run={run}
          project={project}
          projects={projects}
          tab={tab}
          onTab={setTab}
          editing={editing}
          onDoneEditing={() => setEditing(false)}
          onOpenTicket={onOpenTicket}
        />
      </Drawer.Body>
    </>
  );
}
