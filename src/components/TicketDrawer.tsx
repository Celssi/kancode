'use client';

import { useRef } from 'react';
import { CloseButton, Drawer, Portal } from '@chakra-ui/react';
import type { Project, Ticket } from '@shared/types';
import { TicketDrawerBody } from '@/components/ticket-drawer/TicketDrawerBody';

export function TicketDrawer({
  ticket,
  project,
  projects,
  onOpenTicket,
  onClose,
}: {
  ticket: Ticket | null;
  project: Project | null;
  projects: Project[];
  onOpenTicket: (ticketId: string) => void;
  onClose: () => void;
}) {
  const contentRef = useRef<HTMLDivElement>(null);
  return (
    <Drawer.Root
      open={ticket !== null}
      initialFocusEl={() => contentRef.current}
      onOpenChange={(e) => {
        if (!e.open) onClose();
      }}
      placement={{ base: 'bottom', md: 'end' }}
      size={{ base: 'full', md: 'lg' }}
    >
      <Portal>
        <Drawer.Backdrop />
        <Drawer.Positioner>
          <Drawer.Content
            ref={contentRef}
            tabIndex={-1}
            outline='none'
            borderTopRadius={{ base: '2xl', md: 0 }}
            maxH={{ base: '94dvh', md: '100dvh' }}
            pb='env(safe-area-inset-bottom)'
          >
            {ticket ? (
              <TicketDrawerBody
                key={`${ticket.id}:${ticket.status === 'needs_input' || ticket.status === 'needs_approval' ? ticket.status : 'idle'}`}
                ticket={ticket}
                project={project}
                projects={projects}
                onOpenTicket={onOpenTicket}
                onClose={onClose}
              />
            ) : null}
            <Drawer.CloseTrigger asChild>
              <CloseButton size='sm' />
            </Drawer.CloseTrigger>
          </Drawer.Content>
        </Drawer.Positioner>
      </Portal>
    </Drawer.Root>
  );
}
