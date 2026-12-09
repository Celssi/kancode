'use client';

import { Badge, Box, Button, HStack, Stack, Text } from '@chakra-ui/react';
import { LuGitBranch, LuLayers } from 'react-icons/lu';
import type { Ticket } from '@shared/types';
import { STATUS_COLOR, STATUS_LABEL } from '@/lib/board';
import { useTickets } from '@/lib/firestore';

function sortParts(parts: Ticket[]): Ticket[] {
  return parts.toSorted(
    (a, b) => a.order - b.order || a.createdAt - b.createdAt
  );
}

/** Parent ↔ parts links after a ticket split. */
export function SplitTicketLinks({
  ticket,
  onOpen,
}: {
  ticket: Ticket;
  onOpen: (ticketId: string) => void;
}) {
  const tickets = useTickets(ticket.projectId);
  const byId = new Map((tickets ?? []).map(t => [t.id, t]));

  const parentId = ticket.splitFromTicketId;
  const parent = parentId ? byId.get(parentId) : undefined;

  const partIds = ticket.splitIntoTicketIds ?? [];
  const partsFromField = partIds.flatMap(id => byId.get(id) ?? []);
  const partsFromQuery = (tickets ?? []).filter(
    t => t.splitFromTicketId === ticket.id
  );
  const parts = sortParts(
    partsFromField.length > 0 ? partsFromField : partsFromQuery
  );

  if (!parent && parts.length === 0) return null;

  const splitParentOnly = parts.length > 0 && !parent;

  return (
    <Stack gap={3} mt={6}>
      {splitParentOnly ? (
        <Text fontSize="sm" color="fg.muted">
          Päätiketti ei käynnistä agenttia. Työ tehdään alla olevissa osissa
          järjestyksessä; avaa ensimmäinen osa seurataksesi ajoa.
        </Text>
      ) : null}
      {parent ? (
        <Stack gap={1.5}>
          <Text fontSize="sm" fontWeight="semibold">
            Pilkottu tiketistä
          </Text>
          <PartRow
            index={null}
            part={parent}
            onOpen={() => onOpen(parent.id)}
          />
        </Stack>
      ) : null}
      {parts.length > 0 ? (
        <Stack gap={1.5}>
          <HStack gap={2}>
            <Text fontSize="sm" fontWeight="semibold">
              Pilkon osat ({parts.length})
            </Text>
            <Badge size="sm" variant="subtle">
              Ajetaan järjestyksessä
            </Badge>
          </HStack>
          <Text fontSize="xs" color="fg.subtle">
            Yhteinen git-haara ja yksi PR. Osat ajetaan järjestyksessä;
            riskiarvio kerran päätiketille.
          </Text>
          {parts.map((part, index) => (
            <PartRow
              key={part.id}
              index={index + 1}
              part={part}
              onOpen={() => onOpen(part.id)}
            />
          ))}
        </Stack>
      ) : null}
    </Stack>
  );
}

function PartRow({
  index,
  part,
  onOpen,
}: {
  index: number | null;
  part: Ticket;
  onOpen: () => void;
}) {
  return (
    <Button
      variant="outline"
      size="sm"
      justifyContent="flex-start"
      h="auto"
      py={2}
      px={3}
      onClick={onOpen}
    >
      <HStack gap={2} w="full" minW={0}>
        <Box flexShrink={0} color="fg.muted">
          {index === null ? <LuGitBranch /> : <LuLayers />}
        </Box>
        {index !== null ? (
          <Text
            fontSize="xs"
            color="fg.muted"
            fontWeight="semibold"
            flexShrink={0}
          >
            {index}.
          </Text>
        ) : null}
        <Text fontSize="sm" truncate flex={1} textAlign="left">
          {part.title}
        </Text>
        <Badge
          size="sm"
          colorPalette={STATUS_COLOR[part.status]}
          flexShrink={0}
        >
          {STATUS_LABEL[part.status]}
        </Badge>
      </HStack>
    </Button>
  );
}
