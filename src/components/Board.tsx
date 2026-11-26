'use client';

import { useState } from 'react';
import { Badge, Box, Flex, Heading, HStack, IconButton, Stack, Text } from '@chakra-ui/react';
import {
  DndContext,
  MouseSensor,
  TouchSensor,
  useDroppable,
  useSensor,
  useSensors,
  type DragEndEvent,
} from '@dnd-kit/core';
import { LuPlus } from 'react-icons/lu';
import type { Ticket } from '@shared/types';
import { COLUMNS, canDrop, columnOf, sortTickets, type ColumnDef } from '@/lib/board';
import { updateTicket } from '@/lib/firestore';
import { api } from '@/lib/apiClient';
import { toaster } from '@/components/ui/toaster-instance';
import { TicketCard } from '@/components/TicketCard';

function Column({
  column,
  tickets,
  onOpen,
  onAdd,
}: {
  column: ColumnDef;
  tickets: Ticket[];
  onOpen: (id: string) => void;
  onAdd?: () => void;
}) {
  const { setNodeRef, isOver } = useDroppable({ id: column.id });
  return (
    <Flex
      ref={setNodeRef}
      direction="column"
      flex={{ base: '0 0 86vw', md: '0 0 300px' }}
      maxW={{ base: '420px', md: '300px' }}
      scrollSnapAlign="start"
      bg={isOver ? 'bg.emphasized' : 'bg.column'}
      borderRadius="2xl"
      p={2}
      transition="background 0.15s"
      minH="0"
    >
      <HStack px={2} py={1.5} justify="space-between">
        <HStack gap={2}>
          <Heading size="sm">{column.title}</Heading>
          <Badge size="sm" variant="subtle">
            {tickets.length}
          </Badge>
        </HStack>
        {onAdd ? (
          <IconButton aria-label="Uusi tiketti" size="xs" variant="ghost" onClick={onAdd}>
            <LuPlus />
          </IconButton>
        ) : null}
      </HStack>
      <Stack gap={2} overflowY="auto" flex="1" px={0.5} pb={2} minH="80px">
        {tickets.map(ticket => (
          <TicketCard key={ticket.id} ticket={ticket} onOpen={onOpen} />
        ))}
        {tickets.length === 0 ? (
          <Text fontSize="xs" color="fg.subtle" px={2} py={4} textAlign="center">
            {column.id === 'agent' ? 'Raahaa tiketti tähän käynnistääksesi agentin' : 'Tyhjä'}
          </Text>
        ) : null}
      </Stack>
    </Flex>
  );
}

export function Board({
  tickets,
  onOpen,
  onAdd,
}: {
  tickets: Ticket[];
  onOpen: (id: string) => void;
  onAdd: (status: 'backlog' | 'todo') => void;
}) {
  const [busy, setBusy] = useState(false);
  const sensors = useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: 6 } }),
    // Long press on touch, so horizontal swipes still scroll the board.
    useSensor(TouchSensor, { activationConstraint: { delay: 250, tolerance: 8 } })
  );

  const handleDragEnd = async (event: DragEndEvent) => {
    const ticket = tickets.find(t => t.id === event.active.id);
    const target = COLUMNS.find(c => c.id === event.over?.id);
    if (!ticket || !target || busy || !canDrop(ticket, target)) return;
    setBusy(true);
    try {
      if (target.dropStatus === null) {
        await api(`/api/tickets/${ticket.id}/start`, {});
        toaster.success({ title: 'Agentti käynnistetty', description: ticket.title });
      } else {
        await updateTicket(ticket.id, { status: target.dropStatus, order: Date.now() });
      }
    } catch (error) {
      toaster.error({
        title: 'Siirto ei onnistunut',
        description: error instanceof Error ? error.message : undefined,
      });
    } finally {
      setBusy(false);
    }
  };

  return (
    <DndContext sensors={sensors} onDragEnd={handleDragEnd}>
      <Box
        as="section"
        aria-label="Kanban-taulu"
        display="flex"
        gap={3}
        overflowX="auto"
        scrollSnapType={{ base: 'x mandatory', md: 'none' }}
        px={{ base: 3, md: 6 }}
        pb={3}
        h="full"
        css={{ scrollPaddingInline: '0.75rem' }}
      >
        {COLUMNS.map(column => (
          <Column
            key={column.id}
            column={column}
            tickets={sortTickets(
              tickets.filter(t => columnOf(t.status).id === column.id),
              column.id
            )}
            onOpen={onOpen}
            onAdd={
              column.id === 'backlog' || column.id === 'todo'
                ? () => onAdd(column.id as 'backlog' | 'todo')
                : undefined
            }
          />
        ))}
      </Box>
    </DndContext>
  );
}
