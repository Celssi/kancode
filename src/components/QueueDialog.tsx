'use client';

import { useEffect, useMemo, useState } from 'react';
import {
  Badge,
  Box,
  Center,
  Heading,
  HStack,
  SimpleGrid,
  Spinner,
  Stack,
  Stat,
  Text,
} from '@chakra-ui/react';
import { LuCircleAlert } from 'react-icons/lu';
import { MAX_CONCURRENT_RUNS, type Project } from '@shared/types';
import {
  useActiveRuns,
  useLatestRunEvent,
  useTicketsById,
} from '@/lib/firestore';
import { buildQueue, type QueueEntry } from '@/lib/queue';
import { PHASE_LABEL, PRIORITY_LABEL, RUN_KIND_LABEL } from '@/lib/board';
import { formatDuration } from '@/lib/runHistory';
import { AppDialog } from '@/components/ui/app-dialog';

const TICK_MS = 15_000;

/** The current time, refreshed every `intervalMs`. */
function useNow(intervalMs: number) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), intervalMs);
    return () => clearInterval(id);
  }, [intervalMs]);
  return now;
}

function Tile({ label, value }: { label: string; value: string }) {
  return (
    <Stat.Root borderWidth="1px" borderRadius="md" p={3}>
      <Stat.Label>{label}</Stat.Label>
      <Stat.ValueText fontSize="xl">{value}</Stat.ValueText>
    </Stat.Root>
  );
}

/** The newest line of a running run's log. */
function LatestEvent({ runId }: { runId: string }) {
  const event = useLatestRunEvent(runId);
  if (!event) return null;
  return (
    <Text fontSize="xs" color="fg.muted" lineClamp={2} wordBreak="break-word">
      {event.text}
    </Text>
  );
}

function stateLabel({ run, stale }: QueueEntry): string {
  if (run.status !== 'running') return 'Jonossa';
  return stale ? 'Ei tilapäivityksiä' : PHASE_LABEL[run.phase];
}

function stateColor({ run, stale }: QueueEntry): string {
  if (run.status !== 'running') return 'gray';
  return stale ? 'red' : 'blue';
}

function QueueRow({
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
        {run.priority && run.priority !== 'normal' ? (
          <Badge colorPalette={run.priority === 'high' ? 'red' : 'gray'}>
            {PRIORITY_LABEL[run.priority]}
          </Badge>
        ) : null}
        <Text color="fg.muted">
          {projectName} · {running ? 'käynnissä' : 'odottanut'}{' '}
          {formatDuration(elapsedMs)}
          {running && run.costUsd > 0 ? ` · $${run.costUsd.toFixed(2)}` : ''}
        </Text>
      </HStack>
      {running ? <LatestEvent runId={run.id} /> : null}
    </Stack>
  );
}

function Section({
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
      <Heading size="sm" mb={2}>
        {title}
      </Heading>
      {entries.length === 0 ? (
        <Text fontSize="sm" color="fg.subtle">
          {empty}
        </Text>
      ) : (
        <Stack gap={2}>
          {entries.map(entry => (
            <QueueRow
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

/** Every project's queued and running agent runs, live. */
export function QueueDialog({
  open,
  onClose,
  projects,
  budgetReached,
  onOpenTicket,
}: {
  open: boolean;
  onClose: () => void;
  projects: Project[];
  budgetReached: boolean;
  onOpenTicket: (projectId: string, ticketId: string) => void;
}) {
  const now = useNow(TICK_MS);
  const runs = useActiveRuns();
  const view = useMemo(
    () => (runs ? buildQueue(runs, now) : null),
    [runs, now]
  );
  const ticketIds = useMemo(
    () => [...new Set((runs ?? []).map(run => run.ticketId))].toSorted(),
    [runs]
  );
  const tickets = useTicketsById(ticketIds);
  const titles = useMemo(
    () => new Map((tickets ?? []).map(t => [t.id, t.title])),
    [tickets]
  );
  const projectNames = useMemo(
    () => new Map(projects.map(p => [p.id, p.name])),
    [projects]
  );
  const titleOf = (id: string) =>
    titles.get(id) ?? (tickets === null ? '…' : 'Tiketti');
  const projectName = (id: string) =>
    projectNames.get(id) ?? 'Poistettu projekti';
  const openEntry = (entry: QueueEntry) => {
    onOpenTicket(entry.run.projectId, entry.run.ticketId);
    onClose();
  };

  return (
    <AppDialog open={open} onClose={onClose} size="lg" title="Jono">
      {view ? (
        <Stack gap={6}>
          <SimpleGrid columns={2} gap={3}>
            <Tile
              label="Käynnissä"
              value={`${view.running.length} / ${MAX_CONCURRENT_RUNS}`}
            />
            <Tile label="Jonossa" value={String(view.queued.length)} />
          </SimpleGrid>
          {budgetReached && view.queued.length > 0 ? (
            <HStack
              gap={2}
              align="start"
              fontSize="sm"
              color="orange.fg"
              bg="orange.subtle"
              borderRadius="md"
              px={3}
              py={2}
            >
              <LuCircleAlert />
              <Text>
                Kuukausibudjetti on käytetty: jonossa olevat ajot eivät
                käynnisty ennen kuin budjettia nostetaan tai kuukausi vaihtuu.
              </Text>
            </HStack>
          ) : null}
          <Section
            title="Käynnissä"
            empty="Mikään ajo ei ole käynnissä."
            entries={view.running}
            titleOf={titleOf}
            projectName={projectName}
            onOpen={openEntry}
          />
          <Section
            title="Jonossa"
            empty="Jono on tyhjä."
            entries={view.queued}
            titleOf={titleOf}
            projectName={projectName}
            onOpen={openEntry}
          />
        </Stack>
      ) : (
        <Center py={8}>
          <Spinner />
        </Center>
      )}
    </AppDialog>
  );
}
