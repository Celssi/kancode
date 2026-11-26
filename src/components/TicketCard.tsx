'use client';

import { Badge, Box, HStack, Spinner, Text } from '@chakra-ui/react';
import { useDraggable } from '@dnd-kit/core';
import {
  LuCircleAlert,
  LuClock,
  LuGitPullRequest,
  LuImage,
  LuMessageCircleQuestion,
} from 'react-icons/lu';
import type { Ticket } from '@shared/types';
import { isQueued, timeAgo } from '@/lib/board';

const PRIORITY_STRIPE = {
  high: 'red.solid',
  normal: 'transparent',
  low: 'border.emphasized',
} as const;

function StatusBadge({ ticket }: { ticket: Ticket }) {
  if (isQueued(ticket)) {
    return (
      <Badge colorPalette="cyan" size="sm" gap={1}>
        <LuClock /> Jonossa
      </Badge>
    );
  }
  if (ticket.status === 'in_progress') {
    return (
      <Badge colorPalette="blue" size="sm" gap={1}>
        <Spinner size="xs" /> Agentti työssä
      </Badge>
    );
  }
  if (ticket.status === 'needs_input') {
    return (
      <Badge colorPalette="orange" size="sm" gap={1}>
        <LuMessageCircleQuestion /> Odottaa vastaustasi
      </Badge>
    );
  }
  if (ticket.status === 'failed') {
    return (
      <Badge colorPalette="red" size="sm" gap={1}>
        <LuCircleAlert /> Epäonnistui
      </Badge>
    );
  }
  return null;
}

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
      borderColor={
        ticket.status === 'needs_input'
          ? 'orange.emphasized'
          : ticket.status === 'failed'
            ? 'red.emphasized'
            : 'border'
      }
      borderLeftWidth="3px"
      borderLeftColor={PRIORITY_STRIPE[ticket.priority]}
      borderRadius="xl"
      px={3}
      py={2.5}
      shadow={isDragging ? 'lg' : 'xs'}
      opacity={isDragging ? 0.9 : 1}
      zIndex={isDragging ? 10 : undefined}
      position="relative"
      cursor={isDragging ? 'grabbing' : 'pointer'}
      touchAction="manipulation"
      transition="border-color 0.15s, transform 0.05s"
      _hover={{ borderColor: 'border.emphasized' }}
      _focusVisible={{ outline: '2px solid', outlineColor: 'purple.solid' }}
      onClick={() => onOpen(ticket.id)}
    >
      <Text fontWeight="medium" fontSize="sm" lineClamp={3} lineHeight="1.4">
        {ticket.title}
      </Text>
      <HStack mt={2} gap={1.5} flexWrap="wrap" align="center">
        <StatusBadge ticket={ticket} />
        {ticket.prNumber ? (
          <Badge
            size="sm"
            variant="subtle"
            colorPalette={
              ticket.ciState === 'failure'
                ? 'red'
                : ticket.ciState === 'success'
                  ? 'green'
                  : 'gray'
            }
            gap={1}
          >
            <LuGitPullRequest /> #{ticket.prNumber}
            {ticket.ciState === 'pending' ? <Spinner size="xs" /> : null}
          </Badge>
        ) : null}
        {ticket.attachments?.length ? (
          <HStack gap={1} color="fg.muted" fontSize="xs">
            <LuImage /> {ticket.attachments.length}
          </HStack>
        ) : null}
        <Text fontSize="xs" color="fg.subtle" ms="auto">
          {timeAgo(ticket.updatedAt)}
        </Text>
      </HStack>
    </Box>
  );
}
