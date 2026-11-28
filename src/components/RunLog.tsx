'use client';

import { useEffect, useRef, useState } from 'react';
import {
  Badge,
  Box,
  Button,
  HStack,
  Spinner,
  Stack,
  Text,
} from '@chakra-ui/react';
import { LuChevronDown, LuChevronRight } from 'react-icons/lu';
import type { Run } from '@shared/types';
import { useRunEvents, useRuns } from '@/lib/firestore';
import { formatDateTime, RUN_KIND_LABEL } from '@/lib/board';
import { formatDuration, runDurationMs, runTotals } from '@/lib/runHistory';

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

const STATUS_LABEL: Record<Run['status'], string> = {
  queued: 'Jonossa',
  running: 'Käynnissä',
  succeeded: 'Onnistui',
  needs_input: 'Kysyi',
  needs_approval: 'Odotti lupaa',
  failed: 'Epäonnistui',
};

const STATUS_COLOR: Record<Run['status'], string> = {
  queued: 'gray',
  running: 'blue',
  succeeded: 'green',
  needs_input: 'orange',
  needs_approval: 'orange',
  failed: 'red',
};

const PAGE = 10;

/** The run's event log, followed while the run is active. */
function RunEvents({ run }: { run: Run }) {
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
  );
}

/** One run: a header that opens its log, the error, and the summary. */
export function RunLog({
  run,
  open,
  onToggle,
}: {
  run: Run;
  open: boolean;
  onToggle: () => void;
}) {
  const active = run.status === 'running' || run.status === 'queued';
  const duration = runDurationMs(run);
  return (
    <Stack gap={2}>
      <HStack
        as="button"
        gap={2}
        flexWrap="wrap"
        fontSize="xs"
        textAlign="left"
        cursor="pointer"
        aria-expanded={open}
        onClick={onToggle}
      >
        {open ? <LuChevronDown /> : <LuChevronRight />}
        <Badge colorPalette={STATUS_COLOR[run.status]}>
          {active ? <Spinner size="xs" /> : null}
          {RUN_KIND_LABEL[run.kind]} ·{' '}
          {run.status === 'running'
            ? PHASE_LABEL[run.phase]
            : STATUS_LABEL[run.status]}
        </Badge>
        <Text color="fg.muted">
          {formatDateTime(run.startedAt)}
          {duration !== null ? ` · ${formatDuration(duration)}` : ''} ·{' '}
          {run.turns} kierrosta · ${run.costUsd.toFixed(2)}
        </Text>
      </HStack>
      {run.error ? (
        <Text fontSize="sm" color="red.fg">
          {run.error}
        </Text>
      ) : null}
      {open && run.summary && !active ? (
        <Text fontSize="sm" color="fg.muted" whiteSpace="pre-wrap">
          {run.summary}
        </Text>
      ) : null}
      {open ? <RunEvents run={run} /> : null}
    </Stack>
  );
}

/**
 * A ticket's runs, newest first: totals, then each run with its log. The
 * newest run is open; older ones open on demand, so only the logs being
 * read are listened to.
 */
export function RunHistory({ ticketId }: { ticketId: string }) {
  const [count, setCount] = useState(PAGE);
  // null = nothing toggled yet: the newest run is open.
  const [opened, setOpened] = useState<ReadonlySet<string> | null>(null);
  const runs = useRuns(ticketId, count);
  if (runs === null) return <Spinner size="sm" />;
  if (runs.length === 0) {
    return (
      <Text fontSize="sm" color="fg.subtle">
        Agenttia ei ole vielä ajettu.
      </Text>
    );
  }
  const newest = runs[0]?.id;
  const isOpen = (id: string) => (opened ? opened.has(id) : id === newest);
  const toggle = (id: string) => {
    const next = new Set(opened ?? (newest ? [newest] : []));
    if (next.has(id)) next.delete(id);
    else next.add(id);
    setOpened(next);
  };
  const totals = runTotals(runs);
  const more = runs.length === count;

  return (
    <Stack gap={5}>
      <Text fontSize="xs" color="fg.muted">
        {totals.count}
        {more ? '+' : ''} ajoa · ${totals.costUsd.toFixed(2)} · {totals.turns}{' '}
        kierrosta
        {totals.failed ? ` · ${totals.failed} epäonnistui` : ''}
      </Text>
      {runs.map(run => (
        <RunLog
          key={run.id}
          run={run}
          open={isOpen(run.id)}
          onToggle={() => toggle(run.id)}
        />
      ))}
      {more ? (
        <Button
          size="sm"
          variant="ghost"
          alignSelf="start"
          onClick={() => setCount(c => c + PAGE)}
        >
          Näytä vanhemmat ajot
        </Button>
      ) : null}
    </Stack>
  );
}
