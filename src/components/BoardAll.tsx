'use client';

import { useMemo } from 'react';
import type { ActiveRunSlice } from '@shared/runDisplay';
import { useAllTickets, useProjects } from '@/lib/firestore';
import { filterTickets, type TicketFilter } from '@/lib/board';
import { Board } from '@/components/Board';

export function BoardAll({
  filter,
  activeRunByTicketId,
  onOpen,
  onAdd,
}: {
  filter: TicketFilter;
  activeRunByTicketId: Map<string, ActiveRunSlice>;
  onOpen: (id: string) => void;
  onAdd: (status: 'backlog' | 'todo') => void;
}) {
  const projects = useProjects();
  const tickets = useAllTickets();

  const projectNameById = useMemo(() => {
    const map = new Map<string, string>();
    for (const project of projects ?? []) {
      map.set(project.id, project.name);
    }
    return map;
  }, [projects]);

  // Only the shown projects may be dragged into; the rest stay put.
  const projectIds = useMemo(
    () => new Set((projects ?? []).map(p => p.id)),
    [projects]
  );

  const filtered = useMemo(
    () => filterTickets(tickets ?? [], filter),
    [tickets, filter]
  );

  if (tickets === null) {
    return null;
  }

  return (
    <Board
      tickets={filtered}
      activeRunByTicketId={activeRunByTicketId}
      projectNameById={projectNameById}
      projectIds={projectIds}
      onOpen={onOpen}
      onAdd={onAdd}
    />
  );
}
