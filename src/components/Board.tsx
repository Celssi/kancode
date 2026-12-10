'use client';

import { useEffect, useRef, useState } from 'react';
import {
  Box,
  Button,
  Flex,
  Heading,
  HStack,
  IconButton,
  Stack,
  Text,
} from '@chakra-ui/react';
import {
  DndContext,
  DragOverlay,
  MouseSensor,
  TouchSensor,
  useDroppable,
  useSensor,
  useSensors,
  type DragEndEvent,
  type DragStartEvent,
} from '@dnd-kit/core';
import { LuPlus } from 'react-icons/lu';
import type { Ticket } from '@shared/types';
import type { ActiveRunSlice } from '@shared/runDisplay';
import {
  COLUMNS,
  canDrop,
  columnOf,
  sortTickets,
  type ColumnDef,
} from '@/lib/board';
import { api } from '@/lib/apiClient';
import { toaster } from '@/components/ui/toaster-instance';
import { showError } from '@/lib/notify';
import { TicketCard, TicketCardOverlay } from '@/components/TicketCard';

const EMPTY_TEXT: Record<ColumnDef['id'], string> = {
  backlog: 'Ideat ja myöhemmin tehtävät',
  todo: 'Raahaa tiketti tähän, niin agentti aloittaa',
  agent: 'Agentin käynnissä olevat työt',
  review: 'Avoimet PR:t odottavat CI:tä',
  done: 'Mergetyt tiketit',
};

function Dot({ color }: { color: string }) {
  return (
    <Box
      boxSize="8px"
      borderRadius="full"
      bg={`${color}.solid`}
      flexShrink={0}
    />
  );
}

function Column({
  column,
  tickets,
  activeRunByTicketId,
  projectNameById,
  projectIds,
  onOpen,
  onAdd,
  registerRef,
  dragged,
}: {
  dragged: Ticket | null;
  column: ColumnDef;
  tickets: Ticket[];
  activeRunByTicketId: Map<string, ActiveRunSlice>;
  projectNameById?: Map<string, string>;
  projectIds?: ReadonlySet<string>;
  onOpen: (id: string) => void;
  onAdd?: () => void;
  registerRef: (el: HTMLDivElement | null) => void;
}) {
  const { setNodeRef, isOver: over } = useDroppable({ id: column.id });
  // Only columns the dragged ticket may enter react to it.
  const accepts = dragged !== null && canDrop(dragged, column, projectIds);
  const isOver = over && accepts;
  return (
    <Flex
      ref={el => {
        setNodeRef(el);
        registerRef(el);
      }}
      data-column={column.id}
      direction="column"
      flex={{ base: '0 0 calc(100vw - 2rem)', md: '1 1 0' }}
      maxW={{ base: '440px', md: 'none' }}
      minW={{ md: '240px' }}
      scrollSnapAlign="center"
      bg="bg.column"
      borderRadius="2xl"
      borderWidth="1px"
      borderColor={
        isOver
          ? `${column.color}.solid`
          : accepts
            ? 'border.emphasized'
            : 'transparent'
      }
      borderStyle={accepts && !isOver ? 'dashed' : 'solid'}
      opacity={
        dragged && !accepts && columnOf(dragged.status).id !== column.id
          ? 0.55
          : 1
      }
      transition="border-color 0.15s"
      minH="0"
    >
      <HStack px={3} h="44px" flexShrink={0} justify="space-between">
        <HStack gap={2}>
          <Dot color={column.color} />
          <Heading size="sm">{column.title}</Heading>
          <Text fontSize="xs" color="fg.muted" fontWeight="medium">
            {tickets.length}
          </Text>
        </HStack>
        {onAdd ? (
          <IconButton
            aria-label={`Uusi tiketti: ${column.title}`}
            size="xs"
            variant="ghost"
            onClick={onAdd}
          >
            <LuPlus />
          </IconButton>
        ) : null}
      </HStack>
      <Stack gap={2} overflowY="auto" flex="1" px={2} pt={0.5} pb={2}>
        {tickets.map(ticket => (
          <TicketCard
            key={ticket.id}
            ticket={ticket}
            activeRun={activeRunByTicketId.get(ticket.id)}
            projectName={projectNameById?.get(ticket.projectId)}
            onOpen={onOpen}
          />
        ))}
        {tickets.length === 0 ? (
          <Flex
            align="center"
            justify="center"
            minH="88px"
            borderWidth="1px"
            borderStyle="dashed"
            borderColor={isOver ? `${column.color}.solid` : 'border'}
            borderRadius="xl"
            px={4}
          >
            <Text fontSize="xs" color="fg.subtle" textAlign="center">
              {EMPTY_TEXT[column.id]}
            </Text>
          </Flex>
        ) : null}
      </Stack>
    </Flex>
  );
}

function scrollToColumn(
  columns: Map<string, HTMLDivElement>,
  id: ColumnDef['id'],
  behavior: ScrollBehavior
) {
  columns
    .get(id)
    ?.scrollIntoView({ behavior, inline: 'center', block: 'nearest' });
}

export function Board({
  tickets,
  activeRunByTicketId,
  projectNameById,
  projectIds,
  onOpen,
  onAdd,
}: {
  tickets: Ticket[];
  activeRunByTicketId: Map<string, ActiveRunSlice>;
  projectNameById?: Map<string, string>;
  /**
   * The projects on the board, if the board spans more than one. A ticket
   * may be dragged only while its own project is on the board.
   */
  projectIds?: ReadonlySet<string>;
  onOpen: (id: string) => void;
  onAdd: (status: 'backlog' | 'todo') => void;
}) {
  const busy = useRef(false);
  const [dragged, setDragged] = useState<Ticket | null>(null);
  const [active, setActive] = useState<ColumnDef['id']>('todo');
  const scroller = useRef<HTMLDivElement>(null);
  const columnEls = useRef(new Map<string, HTMLDivElement>());
  const sensors = useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: 6 } }),
    // Long press on touch, so horizontal swipes still scroll the board.
    useSensor(TouchSensor, {
      activationConstraint: { delay: 250, tolerance: 8 },
    })
  );

  const scrollTo = (id: ColumnDef['id']) =>
    scrollToColumn(columnEls.current, id, 'smooth');

  // Phones open on Todo, and the tab bar follows the column nearest the
  // centre of the board.
  useEffect(() => {
    scrollToColumn(columnEls.current, 'todo', 'auto');
    const root = scroller.current;
    if (!root) return;
    let frame = 0;
    const update = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        const box = root.getBoundingClientRect();
        const centre = box.left + box.width / 2;
        let best: ColumnDef['id'] = 'todo';
        let bestDistance = Infinity;
        columnEls.current.forEach((el, id) => {
          const r = el.getBoundingClientRect();
          const distance = Math.abs(r.left + r.width / 2 - centre);
          if (distance < bestDistance) {
            bestDistance = distance;
            best = id as ColumnDef['id'];
          }
        });
        setActive(best);
      });
    };
    update();
    root.addEventListener('scroll', update, { passive: true });
    return () => {
      cancelAnimationFrame(frame);
      root.removeEventListener('scroll', update);
    };
  }, [columnEls, scroller]);

  const byColumn = (id: ColumnDef['id']) =>
    sortTickets(
      tickets.filter(t => columnOf(t.status).id === id),
      id
    );

  const handleDragStart = (event: DragStartEvent) =>
    setDragged(tickets.find(t => t.id === event.active.id) ?? null);

  const handleDragEnd = async (event: DragEndEvent) => {
    setDragged(null);
    const ticket = tickets.find(t => t.id === event.active.id);
    const target = COLUMNS.find(c => c.id === event.over?.id);
    if (
      !ticket ||
      !target ||
      busy.current ||
      !canDrop(ticket, target, projectIds)
    ) {
      return;
    }
    busy.current = true;
    try {
      if (target.dropStatus === null) {
        const { runId } = await api<{ runId: string | null }>(
          `/api/tickets/${ticket.id}/start`,
          {}
        );
        toaster.success({
          title: runId ? 'Lisätty agentin jonoon' : 'Odottaa riippuvuuksia',
          description: ticket.title,
        });
      } else {
        await api(`/api/tickets/${ticket.id}/status`, {
          status: target.dropStatus,
        });
      }
    } catch (error) {
      showError('Siirto ei onnistunut', error);
    } finally {
      busy.current = false;
    }
  };

  return (
    <Flex direction="column" h="full">
      <HStack
        display={{ base: 'flex', md: 'none' }}
        gap={1.5}
        px={3}
        pb={2}
        overflowX="auto"
        flexShrink={0}
        css={{ scrollbarWidth: 'none' }}
      >
        {COLUMNS.map(column => {
          const count = tickets.filter(
            t => columnOf(t.status).id === column.id
          ).length;
          const selected = active === column.id;
          return (
            <Button
              key={column.id}
              size="xs"
              borderRadius="full"
              variant={selected ? 'solid' : 'subtle'}
              colorPalette={selected ? column.color : 'gray'}
              onClick={() => scrollTo(column.id)}
              flexShrink={0}
            >
              {column.title}
              <Text as="span" fontSize="xs" opacity={0.75}>
                {count}
              </Text>
            </Button>
          );
        })}
      </HStack>
      <DndContext
        sensors={sensors}
        onDragStart={handleDragStart}
        onDragEnd={handleDragEnd}
        onDragCancel={() => setDragged(null)}
      >
        <Box
          ref={scroller}
          as="section"
          aria-label="Kanban-taulu"
          display="flex"
          gap={3}
          overflowX="auto"
          scrollSnapType={{ base: 'x mandatory', md: 'none' }}
          px={{ base: 4, md: 6 }}
          pb={{ base: 3, md: 6 }}
          flex="1"
          minH={0}
          css={{ scrollPaddingInline: '1rem' }}
        >
          {COLUMNS.map(column => (
            <Column
              key={column.id}
              column={column}
              tickets={byColumn(column.id)}
              activeRunByTicketId={activeRunByTicketId}
              projectNameById={projectNameById}
              projectIds={projectIds}
              dragged={dragged}
              onOpen={onOpen}
              registerRef={el => {
                if (el) columnEls.current.set(column.id, el);
                else columnEls.current.delete(column.id);
              }}
              onAdd={
                column.id === 'backlog' || column.id === 'todo'
                  ? () => onAdd(column.id as 'backlog' | 'todo')
                  : undefined
              }
            />
          ))}
        </Box>
        <DragOverlay dropAnimation={null}>
          {dragged ? (
            <TicketCardOverlay
              ticket={dragged}
              activeRun={activeRunByTicketId.get(dragged.id)}
            />
          ) : null}
        </DragOverlay>
      </DndContext>
    </Flex>
  );
}
