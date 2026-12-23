'use client';

import { Menu } from '@chakra-ui/react';
import { LuCircleCheck, LuInbox, LuPlay } from 'react-icons/lu';
import type { Ticket } from '@shared/types';
import { moveTicket, type TicketAction } from './runTicketAction';

export function MoveItems({
  ticket,
  run,
}: {
  ticket: Ticket;
  run: TicketAction;
}) {
  return (
    <Menu.ItemGroup>
      <Menu.ItemGroupLabel>Siirrä</Menu.ItemGroupLabel>
      {ticket.status !== 'backlog' ? (
        <Menu.Item
          value="backlog"
          onClick={() => moveTicket(run, ticket, 'backlog')}
        >
          <LuInbox /> Backlogiin
        </Menu.Item>
      ) : null}
      <Menu.Item value="todo" onClick={() => moveTicket(run, ticket, 'todo')}>
        <LuPlay /> Todoon – agentti aloittaa
      </Menu.Item>
      {ticket.status !== 'done' ? (
        <Menu.Item value="done" onClick={() => moveTicket(run, ticket, 'done')}>
          <LuCircleCheck /> Valmiiksi
        </Menu.Item>
      ) : null}
    </Menu.ItemGroup>
  );
}
