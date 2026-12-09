'use client';

import { Box, Button, HStack, Spinner, Text } from '@chakra-ui/react';
import { LuScrollText } from 'react-icons/lu';
import type { Run, Ticket } from '@shared/types';
import { activeRunHeadline, PHASE_LABEL } from '@shared/runDisplay';
import { isQueued, RUN_KIND_LABEL } from '@/lib/board';
import { useLatestRunEvent } from '@/lib/firestore';
import { runElapsedMs } from '@/lib/runHistory';
import { useNow } from '@/hooks/useNow';
import { RunLiveMetrics } from '@/components/RunLiveMetrics';

function isTicketRunLive(ticket: Ticket, run: Run | null): run is Run {
  const queued = isQueued(ticket);
  return Boolean(
    run &&
    (queued ||
      ticket.status === 'in_progress' ||
      run.status === 'running' ||
      run.status === 'queued')
  );
}

function statusSubline(run: Run, latestText: string | null): string | null {
  if (latestText) return latestText;
  const summary = run.summary?.trim();
  return summary ? summary : null;
}

/** Live status for the ticket's current run (all drawer tabs). */
export function TicketActiveRunBanner({
  ticket,
  run,
  onOpenLog,
}: {
  ticket: Ticket;
  run: Run | null;
  onOpenLog: () => void;
}) {
  const now = useNow(5_000);
  const running = run?.status === 'running';
  const latest = useLatestRunEvent(running && run ? run.id : null);
  const latestText =
    latest?.type === 'status' || latest?.type === 'error'
      ? (latest.text ?? null)
      : null;

  if (!isTicketRunLive(ticket, run)) return null;

  const queued = isQueued(ticket);
  const headline =
    activeRunHeadline(run) ??
    (queued ? 'Jonossa agentille' : PHASE_LABEL[run.phase]);
  const subline = statusSubline(run, latestText);
  const durationMs = runElapsedMs(run, now);

  return (
    <Box
      borderWidth="1px"
      borderColor="blue.muted"
      bg="blue.subtle"
      borderRadius="xl"
      p={3}
      mb={4}
      role="status"
      aria-live="polite"
    >
      <HStack
        justify="space-between"
        gap={2}
        mb={subline && subline !== headline ? 1 : 0}
      >
        <HStack gap={2} fontSize="sm" fontWeight="semibold" minW={0}>
          {running ? <Spinner size="sm" /> : null}
          <Text truncate>{headline}</Text>
        </HStack>
        <Button size="xs" variant="ghost" flexShrink={0} onClick={onOpenLog}>
          <LuScrollText /> Loki
        </Button>
      </HStack>
      {subline && subline !== headline ? (
        <Text fontSize="xs" color="fg.muted" lineClamp={2}>
          {subline}
        </Text>
      ) : null}
      <Text fontSize="xs" color="fg.muted" mt={1}>
        {RUN_KIND_LABEL[run.kind]}
        <RunLiveMetrics run={run} durationMs={durationMs} running={running} />
      </Text>
    </Box>
  );
}
