'use client';

import { useEffect, useRef } from 'react';
import { Badge, Box, HStack, Spinner, Stack, Text } from '@chakra-ui/react';
import type { Run } from '@shared/types';
import { useRunEvents } from '@/lib/firestore';
import { formatDateTime } from '@/lib/board';

const PHASE_LABEL: Record<Run['phase'], string> = {
  starting: 'Käynnistyy',
  cloning: 'Kloonaa repoa',
  setup: 'Asentaa riippuvuuksia',
  planning: 'Suunnittelee',
  implementing: 'Toteuttaa',
  verifying: 'Ajaa testejä',
  reviewing: 'Katselmoi',
  pushing: 'Avaa PR:ää',
  done: 'Valmis',
};

const KIND_LABEL: Record<Run['kind'], string> = {
  implement: 'Toteutus',
  fix_ci: 'CI-korjaus',
  resume: 'Jatko',
};

const STATUS_COLOR: Record<Run['status'], string> = {
  queued: 'gray',
  running: 'blue',
  succeeded: 'green',
  needs_input: 'orange',
  failed: 'red',
};

export function RunLog({ run }: { run: Run }) {
  const events = useRunEvents(run.id);
  const endRef = useRef<HTMLDivElement>(null);
  const active = run.status === 'running' || run.status === 'queued';

  const eventCount = events?.length ?? 0;
  // Follow the log while the run is active.
  useEffect(() => {
    if (active && eventCount > 0) {
      endRef.current?.scrollIntoView({ block: 'nearest' });
    }
  }, [eventCount, active]);

  return (
    <Stack gap={2}>
      <HStack gap={2} flexWrap="wrap" fontSize="xs">
        <Badge colorPalette={STATUS_COLOR[run.status]}>
          {active ? <Spinner size="xs" /> : null}
          {KIND_LABEL[run.kind]} ·{' '}
          {run.status === 'running' ? PHASE_LABEL[run.phase] : run.status}
        </Badge>
        <Text color="fg.muted">
          {formatDateTime(run.startedAt)} · {run.turns} kierrosta · $
          {run.costUsd.toFixed(2)}
        </Text>
      </HStack>
      {run.error ? (
        <Text fontSize="sm" color="red.fg">
          {run.error}
        </Text>
      ) : null}
      <Box
        bg="bg.muted"
        borderRadius="lg"
        p={3}
        maxH="50vh"
        overflowY="auto"
        fontFamily="mono"
        fontSize="xs"
        whiteSpace="pre-wrap"
        wordBreak="break-word"
      >
        {events === null ? <Spinner size="sm" /> : null}
        {events?.length === 0 ? (
          <Text color="fg.subtle">Ei vielä tapahtumia.</Text>
        ) : null}
        {events?.map(event => (
          <Text
            key={event.id}
            color={
              event.type === 'tool'
                ? 'fg.muted'
                : event.type === 'error'
                  ? 'red.fg'
                  : event.type === 'status'
                    ? 'purple.fg'
                    : 'fg'
            }
            mb={1.5}
          >
            {event.type === 'tool' ? '› ' : ''}
            {event.text}
          </Text>
        ))}
        <div ref={endRef} />
      </Box>
    </Stack>
  );
}
