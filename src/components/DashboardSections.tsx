'use client';

import { Badge, Box, Heading, HStack, Stack, Text } from '@chakra-ui/react';
import type { Run, Ticket } from '@shared/types';
import { formatShortDateTime, STATUS_COLOR, STATUS_LABEL } from '@/lib/board';
import { formatDuration } from '@/lib/runHistory';
import type { QueueEntry } from '@/lib/queue';
import { QueueRunCard } from '@/components/QueueRunCard';
import { RunLiveMetrics } from '@/components/RunLiveMetrics';

export function RunQueueSection({
  title,
  empty,
  entries,
  titleOf,
  projectName,
  onOpen,
}: {
  title: string;
  empty: string;
  entries: QueueEntry[];
  titleOf: (ticketId: string) => string;
  projectName: (projectId: string) => string;
  onOpen: (entry: QueueEntry) => void;
}) {
  return (
    <Box>
      <Heading size="sm" mb={3}>
        {title}
      </Heading>
      {entries.length === 0 ? (
        <Text fontSize="sm" color="fg.subtle">
          {empty}
        </Text>
      ) : (
        <Stack gap={2}>
          {entries.map(entry => (
            <QueueRunCard
              key={entry.run.id}
              entry={entry}
              title={titleOf(entry.run.ticketId)}
              projectName={projectName(entry.run.projectId)}
              onOpen={() => onOpen(entry)}
            />
          ))}
        </Stack>
      )}
    </Box>
  );
}

export function AttentionCard({
  ticket,
  projectName,
  onOpen,
}: {
  ticket: Ticket;
  projectName: string;
  onOpen: () => void;
}) {
  return (
    <Stack
      as="button"
      gap={1}
      w="full"
      textAlign="left"
      borderWidth="1px"
      borderRadius="lg"
      px={3}
      py={2.5}
      _hover={{ bg: 'bg.muted' }}
      onClick={onOpen}
    >
      <Text fontWeight="medium" wordBreak="break-word">
        {ticket.title}
      </Text>
      <HStack gap={2} flexWrap="wrap" fontSize="xs">
        <Badge colorPalette={STATUS_COLOR[ticket.status]}>
          {STATUS_LABEL[ticket.status]}
        </Badge>
        <Text color="fg.muted">{projectName}</Text>
      </HStack>
    </Stack>
  );
}

export function RecentRunRow({
  run,
  title,
  projectName,
  onOpen,
}: {
  run: Run;
  title: string;
  projectName: string;
  onOpen: () => void;
}) {
  const done = run.finishedAt ?? run.startedAt;
  const duration = run.finishedAt
    ? Math.max(0, run.finishedAt - run.startedAt)
    : 0;
  const outcome =
    run.status === 'succeeded'
      ? 'Onnistui'
      : run.status === 'failed'
        ? 'Epäonnistui'
        : run.status;
  const color =
    run.status === 'succeeded'
      ? 'green'
      : run.status === 'failed'
        ? 'red'
        : 'gray';
  return (
    <HStack
      as="button"
      w="full"
      textAlign="left"
      gap={3}
      px={3}
      py={2}
      borderRadius="md"
      _hover={{ bg: 'bg.muted' }}
      onClick={onOpen}
    >
      <Box flex="1" minW={0}>
        <Text fontSize="sm" fontWeight="medium" lineClamp={1}>
          {title}
        </Text>
        <Text fontSize="xs" color="fg.muted">
          {projectName} · {formatDuration(duration)}
          <RunLiveMetrics run={run} durationMs={duration} running={false} />
        </Text>
      </Box>
      <Badge colorPalette={color} flexShrink={0}>
        {outcome}
      </Badge>
      <Text
        fontSize="xs"
        color="fg.subtle"
        flexShrink={0}
        display={{ base: 'none', sm: 'block' }}
      >
        {formatShortDateTime(done)}
      </Text>
    </HStack>
  );
}
