'use client';

import { useState } from 'react';
import { IconButton, Menu, Portal } from '@chakra-ui/react';
import {
  LuEllipsis,
  LuExternalLink,
  LuGithub,
  LuSplit,
  LuTrash2,
} from 'react-icons/lu';
import type { Project, Ticket } from '@shared/types';
import { updateTicket } from '@/lib/firestore';
import { api } from '@/lib/apiClient';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { MoveItems } from './MoveItems';
import type { TicketAction } from './runTicketAction';

function ProjectItems({
  ticket,
  projects,
  run,
  onClose,
}: {
  ticket: Ticket;
  projects: Project[];
  run: TicketAction;
  onClose: () => void;
}) {
  const changeProject = (target: Project) =>
    void run(
      'project',
      async () => {
        await updateTicket(ticket.id, { projectId: target.id });
        onClose();
      },
      `Siirretty projektiin ${target.name}`
    );
  return (
    <Menu.ItemGroup>
      <Menu.ItemGroupLabel>Siirrä projektiin</Menu.ItemGroupLabel>
      {projects.map(p => (
        <Menu.Item
          key={p.id}
          value={`project:${p.id}`}
          onClick={() => changeProject(p)}
        >
          <LuGithub /> {p.name}
        </Menu.Item>
      ))}
    </Menu.ItemGroup>
  );
}

/** The "…" menu: move, open the PR, change project, delete. */
export function MoreMenu({
  ticket,
  projects,
  active,
  run,
  onClose,
  onSplit,
}: {
  ticket: Ticket;
  projects: Project[];
  active: boolean;
  run: TicketAction;
  onClose: () => void;
  onSplit: () => void;
}) {
  const idle =
    !active &&
    ticket.status !== 'needs_input' &&
    ticket.status !== 'needs_approval';
  const otherProjects = projects.filter(p => p.id !== ticket.projectId);
  const canChangeProject =
    idle &&
    !ticket.branch &&
    !ticket.prNumber &&
    !ticket.blockedBy?.length &&
    otherProjects.length > 0;
  const [confirmOpen, setConfirmOpen] = useState(false);

  const unmerged =
    ticket.status !== 'done' && (ticket.prNumber || ticket.branch);

  const remove = () => {
    setConfirmOpen(false);
    void run('delete', async () => {
      await api(`/api/tickets/${ticket.id}`, undefined, 'DELETE');
      onClose();
    });
  };

  return (
    <Menu.Root positioning={{ placement: 'bottom-end' }}>
      <Menu.Trigger asChild>
        <IconButton aria-label="Lisää toimintoja" variant="outline">
          <LuEllipsis />
        </IconButton>
      </Menu.Trigger>
      <Portal>
        <Menu.Positioner>
          <Menu.Content minW="56">
            {idle ? <MoveItems ticket={ticket} run={run} /> : null}
            {ticket.prUrl ? (
              <Menu.Item value="pr" asChild>
                <a href={ticket.prUrl} target="_blank" rel="noreferrer">
                  <LuExternalLink /> Avaa PR GitHubissa
                </a>
              </Menu.Item>
            ) : null}
            {idle && !ticket.prNumber ? (
              <Menu.Item value="split" onClick={onSplit}>
                <LuSplit /> Pilko pienemmiksi
              </Menu.Item>
            ) : null}
            {canChangeProject ? (
              <ProjectItems
                ticket={ticket}
                projects={otherProjects}
                run={run}
                onClose={onClose}
              />
            ) : null}
            <Menu.Separator />
            <Menu.Item
              value="delete"
              color="fg.error"
              disabled={active}
              onClick={() => setConfirmOpen(true)}
            >
              <LuTrash2 /> Poista tiketti
            </Menu.Item>
          </Menu.Content>
        </Menu.Positioner>
      </Portal>
      <ConfirmDialog
        open={confirmOpen}
        title="Poistetaanko tiketti?"
        description={
          unmerged
            ? 'Sen avoin PR suljetaan ja haara poistetaan GitHubista.'
            : undefined
        }
        onConfirm={remove}
        onCancel={() => setConfirmOpen(false)}
      />
    </Menu.Root>
  );
}
