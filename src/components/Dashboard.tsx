'use client';

import { useMemo } from 'react';
import {
  Badge,
  Box,
  Center,
  Grid,
  GridItem,
  Heading,
  HStack,
  SimpleGrid,
  Spinner,
  Stack,
  Stat,
  Text,
} from '@chakra-ui/react';
import { LuCircleAlert } from 'react-icons/lu';
import {
  MAX_CONCURRENT_RUNS,
  type AppSettings,
  type Project,
  type Run,
  type Ticket,
} from '@shared/types';
import {
  useActiveRuns,
  useAttentionTickets,
  useRecentRuns,
  useTicketsById,
} from '@/lib/firestore';
import { buildQueue, type QueueEntry } from '@/lib/queue';
import { useNow } from '@/hooks/useNow';
import { formatShortDateTime, STATUS_COLOR, STATUS_LABEL } from '@/lib/board';
import { formatDuration } from '@/lib/runHistory';
import { QueueRunCard } from '@/components/QueueRunCard';

const TICK_MS = 15_000;
const DAY_MS = 24 * 60 * 60 * 1000;

function Tile({
  label,
  value,
  hint,
}: {
  label: string;
  value: string;
  hint?: string;
}) {
  return (
    <Stat.Root borderWidth="1px" borderRadius="md" p={3} bg="bg">
      <Stat.Label fontSize="xs">{label}</Stat.Label>
      <Stat.ValueText fontSize="2xl" fontWeight="semibold">
        {value}
      </Stat.ValueText>
      {hint ? (
        <Text fontSize="xs" color="fg.muted" mt={1}>
          {hint}
        </Text>
      ) : null}
    </Stat.Root>
  );
}

function RunQueueSection({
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

function AttentionCard({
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

function RecentRunRow({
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
          {run.costUsd > 0 ? ` · $${run.costUsd.toFixed(2)}` : ''}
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

/** Live overview of agents, queue and items needing you. */
export function Dashboard({
  projects,
  appSettings,
  onOpenTicket,
}: {
  projects: Project[];
  appSettings: AppSettings;
  onOpenTicket: (projectId: string, ticketId: string) => void;
}) {
  const now = useNow(TICK_MS);
  const since = useMemo(() => now - DAY_MS, [now]);
  const runs = useActiveRuns();
  const attention = useAttentionTickets();
  const recent = useRecentRuns(since);

  const view = useMemo(
    () => (runs ? buildQueue(runs, now) : null),
    [runs, now]
  );

  const ticketIds = useMemo(() => {
    const ids = new Set<string>();
    for (const run of runs ?? []) ids.add(run.ticketId);
    for (const run of recent ?? []) ids.add(run.ticketId);
    return [...ids].toSorted();
  }, [runs, recent]);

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

  const finishedRecent = useMemo(() => {
    if (!recent) return null;
    return recent
      .filter(run => run.finishedAt != null)
      .toSorted((a, b) => (b.finishedAt ?? 0) - (a.finishedAt ?? 0))
      .slice(0, 12);
  }, [recent]);

  const attentionSorted = useMemo(() => {
    if (!attention) return null;
    return attention.toSorted((a, b) => b.updatedAt - a.updatedAt);
  }, [attention]);

  const staleCount = view?.running.filter(e => e.stale).length ?? 0;
  const loading =
    runs === null || attention === null || recent === null || view === null;

  const openRun = (entry: QueueEntry) => {
    onOpenTicket(entry.run.projectId, entry.run.ticketId);
  };

  return (
    <Box h="full" overflow="auto" px={{ base: 3, md: 6 }} py={4}>
      {loading ? (
        <Center py={16}>
          <Spinner size="lg" />
        </Center>
      ) : (
        <Stack gap={6} maxW="1200px" mx="auto">
          <Box>
            <Heading size="lg" mb={1}>
              Kojelauta
            </Heading>
            <Text color="fg.muted" fontSize="sm">
              Agenttien tila ja tiketit, jotka odottavat sinua.
            </Text>
          </Box>

          <SimpleGrid columns={{ base: 2, md: 4 }} gap={3}>
            <Tile
              label="Käynnissä"
              value={`${view.running.length} / ${MAX_CONCURRENT_RUNS}`}
              hint={
                staleCount > 0
                  ? `${staleCount} ei päivity (tarkista tikitys)`
                  : undefined
              }
            />
            <Tile label="Jonossa" value={String(view.queued.length)} />
            <Tile
              label="Sinun toimenpiteet"
              value={String(attentionSorted?.length ?? 0)}
            />
            <Tile
              label="Valmiit 24 h"
              value={String(finishedRecent?.length ?? 0)}
            />
          </SimpleGrid>

          {appSettings.budgetReached && view.queued.length > 0 ? (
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
                käynnisty ennen budjetin nostoa.
              </Text>
            </HStack>
          ) : null}

          <Grid templateColumns={{ base: '1fr', lg: '1fr 1fr' }} gap={6}>
            <GridItem>
              <Stack gap={6}>
                <RunQueueSection
                  title="Agentit käynnissä"
                  empty="Ei käynnissä olevia ajoja."
                  entries={view.running}
                  titleOf={titleOf}
                  projectName={projectName}
                  onOpen={openRun}
                />
                <RunQueueSection
                  title="Jono"
                  empty="Jono on tyhjä."
                  entries={view.queued}
                  titleOf={titleOf}
                  projectName={projectName}
                  onOpen={openRun}
                />
              </Stack>
            </GridItem>
            <GridItem>
              <Stack gap={6}>
                <Box>
                  <Heading size="sm" mb={3}>
                    Odottaa sinua
                  </Heading>
                  {!attentionSorted?.length ? (
                    <Text fontSize="sm" color="fg.subtle">
                      Ei avoimia kysymyksiä, hyväksyntöjä tai epäonnistuneita
                      tikettejä.
                    </Text>
                  ) : (
                    <Stack gap={2}>
                      {attentionSorted.map(ticket => (
                        <AttentionCard
                          key={ticket.id}
                          ticket={ticket}
                          projectName={projectName(ticket.projectId)}
                          onOpen={() =>
                            onOpenTicket(ticket.projectId, ticket.id)
                          }
                        />
                      ))}
                    </Stack>
                  )}
                </Box>
                <Box>
                  <Heading size="sm" mb={3}>
                    Viimeisimmät ajot (24 h)
                  </Heading>
                  {!finishedRecent?.length ? (
                    <Text fontSize="sm" color="fg.subtle">
                      Ei valmistuneita ajoja vuorokauden aikana.
                    </Text>
                  ) : (
                    <Stack gap={0} borderWidth="1px" borderRadius="lg" py={1}>
                      {finishedRecent.map(run => (
                        <RecentRunRow
                          key={run.id}
                          run={run}
                          title={titleOf(run.ticketId)}
                          projectName={projectName(run.projectId)}
                          onOpen={() =>
                            onOpenTicket(run.projectId, run.ticketId)
                          }
                        />
                      ))}
                    </Stack>
                  )}
                </Box>
              </Stack>
            </GridItem>
          </Grid>
        </Stack>
      )}
    </Box>
  );
}
