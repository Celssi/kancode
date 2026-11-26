'use client';

import { Badge, Box, HStack, Spinner, Text } from '@chakra-ui/react';
import { useDraggable } from '@dnd-kit/core';
import { LuCircleAlert, LuGitPullRequest, LuMessageCircleQuestion } from 'react-icons/lu';
import type { Ticket } from '@shared/types';
import { STATUS_COLOR, STATUS_LABEL } from '@/lib/board';

const PRIORITY_LABEL = { high: 'Kiireellinen', normal: '', low: 'Matala' } as const;

export function TicketCard({
  ticket,
  onOpen,
}: {
  ticket: Ticket;
  onOpen: (id: string) => void;
}) {
  const { attributes, listeners, setNodeRef, transform, isDragging } =
    useDraggable({ id: ticket.id });
  const style = transform
    ? { transform: `translate3d(${transform.x}px, ${transform.y}px, 0)` }
    : undefined;
  const showStatus = !['backlog', 'todo', 'review', 'done'].includes(ticket.status);

  return (
    <Box
      ref={setNodeRef}
      style={style}
      {...listeners}
      {...attributes}
      as="button"
      textAlign="left"
      w="full"
      bg="bg.panel"
      borderWidth="1px"
      borderColor={ticket.status === 'needs_input' ? 'orange.emphasized' : 'border'}
      borderRadius="xl"
      p={3}
      shadow={isDragging ? 'lg' : 'xs'}
      opacity={isDragging ? 0.85 : 1}
      zIndex={isDragging ? 10 : undefined}
      position="relative"
      cursor="grab"
      touchAction="manipulation"
      _hover={{ borderColor: 'border.emphasized' }}
      onClick={() => onOpen(ticket.id)}
    >
      <Text fontWeight="medium" fontSize="sm" lineClamp={3}>
        {ticket.title}
      </Text>
      <HStack mt={2} gap={2} flexWrap="wrap">
        {showStatus ? (
          <Badge colorPalette={STATUS_COLOR[ticket.status]} size="sm" gap={1}>
            {ticket.status === 'in_progress' ? <Spinner size="xs" /> : null}
            {ticket.status === 'needs_input' ? <LuMessageCircleQuestion /> : null}
            {ticket.status === 'failed' ? <LuCircleAlert /> : null}
            {STATUS_LABEL[ticket.status]}
          </Badge>
        ) : null}
        {PRIORITY_LABEL[ticket.priority] ? (
          <Badge colorPalette={ticket.priority === 'high' ? 'red' : 'gray'} size="sm" variant="outline">
            {PRIORITY_LABEL[ticket.priority]}
          </Badge>
        ) : null}
        {ticket.prNumber ? (
          <Badge
            size="sm"
            variant="subtle"
            colorPalette={
              ticket.ciState === 'failure' ? 'red' : ticket.ciState === 'success' ? 'green' : 'gray'
            }
            gap={1}
          >
            <LuGitPullRequest /> #{ticket.prNumber}
            {ticket.ciState === 'pending' ? <Spinner size="xs" /> : null}
          </Badge>
        ) : null}
      </HStack>
    </Box>
  );
}
