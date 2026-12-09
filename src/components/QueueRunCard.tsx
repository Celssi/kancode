'use client';

import { Badge, HStack, Spinner, Stack, Text } from '@chakra-ui/react';
import type { Priority } from '@shared/types';
import { useLatestRunEvent } from '@/lib/firestore';
import { type QueueEntry } from '@/lib/queue';
import { PHASE_LABEL, PRIORITY_LABEL, RUN_KIND_LABEL } from '@/lib/board';
import { formatDuration } from '@/lib/runHistory';
import { RunLiveMetrics } from '@/components/RunLiveMetrics';

function stateLabel({ run, stale }: QueueEntry): string {
  if (run.status !== 'running') return 'Jonossa';
  return stale ? 'Ei tilapäivityksiä' : PHASE_LABEL[run.phase];
}

function stateColor({ run, stale }: QueueEntry): string {
  if (run.status !== 'running') return 'gray';
  return stale ? 'red' : 'blue';
}

function LatestEvent({ runId }: { runId: string }) {
  const event = useLatestRunEvent(runId);
  if (!event) return null;
  return (
    <Text fontSize="xs" color="fg.muted" lineClamp={2} wordBreak="break-word">
      {event.text}
    </Text>
  );
}

/** One queued or running agent job. */
export function QueueRunCard({
  entry,
  title,
  projectName,
  onOpen,
}: {
  entry: QueueEntry;
  title: string;
  projectName: string;
  onOpen: () => void;
}) {
  const { run, position, elapsedMs, stale } = entry;
  const running = run.status === 'running';
  const priority = run.priority as Priority | undefined;
  return (
    <Stack
      as="button"
      gap={1}
      w="full"
      textAlign="left"
      cursor="pointer"
      borderWidth="1px"
      borderRadius="lg"
      px={3}
      py={2.5}
      _hover={{ bg: 'bg.muted' }}
      onClick={onOpen}
    >
      <HStack gap={2} align="start">
        {position !== null ? (
          <Text fontWeight="semibold" color="fg.muted" minW="1.5em">
            {position}.
          </Text>
        ) : null}
        <Text fontWeight="medium" flex="1" minW={0} wordBreak="break-word">
          {title}
        </Text>
      </HStack>
      <HStack gap={2} flexWrap="wrap" fontSize="xs">
        <Badge colorPalette={stateColor(entry)}>
          {running && !stale ? <Spinner size="xs" /> : null}
          {RUN_KIND_LABEL[run.kind]} · {stateLabel(entry)}
        </Badge>
        {priority && priority !== 'normal' ? (
          <Badge colorPalette={priority === 'high' ? 'red' : 'gray'}>
            {PRIORITY_LABEL[priority]}
          </Badge>
        ) : null}
        <Text color="fg.muted">
          {projectName} · {running ? 'käynnissä' : 'odottanut'}{' '}
          {formatDuration(elapsedMs)}
          <RunLiveMetrics run={run} durationMs={elapsedMs} running={running} />
        </Text>
      </HStack>
      {running ? <LatestEvent runId={run.id} /> : null}
    </Stack>
  );
}
