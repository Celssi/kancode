'use client';

import {
  Box,
  Grid,
  GridItem,
  Heading,
  HStack,
  SimpleGrid,
  Stack,
  Text,
} from '@chakra-ui/react';
import { LuCircleAlert } from 'react-icons/lu';
import {
  type AppSettings,
  type LlmProvider,
  type Run,
  type Ticket,
} from '@shared/types';
import type { QueueEntry, QueueView } from '@/lib/queue';
import type { ActiveRunStats, FinishedRunStats } from '@/lib/runHistory';
import { DashboardLiveMetrics } from '@/components/DashboardLiveMetrics';
import { DashboardMachines } from '@/components/DashboardMachines';
import type { MachineView } from '@/lib/machines';
import { DashboardStats24h } from '@/components/DashboardStats24h';
import {
  AttentionCard,
  RecentRunRow,
  RunQueueSection,
} from '@/components/DashboardSections';
import { DashboardTile } from '@/components/ui/dashboard-tile';

export function DashboardContent({
  view,
  appSettings,
  stats24h,
  machines,
  liveStats,
  metricsUpdatedAt,
  liveNow,
  llmProvider,
  capacity,
  staleCount,
  attentionSorted,
  finishedRecent,
  titleOf,
  projectName,
  onOpenTicket,
  onOpenRun,
}: {
  view: QueueView;
  appSettings: AppSettings;
  stats24h: FinishedRunStats | null;
  machines: MachineView[];
  liveStats: ActiveRunStats;
  metricsUpdatedAt: number | null;
  liveNow: number;
  llmProvider: LlmProvider | null;
  /** Runs all ready machines take at once. */
  capacity: number;
  staleCount: number;
  attentionSorted: Ticket[] | null;
  finishedRecent: Run[] | null;
  titleOf: (id: string) => string;
  projectName: (id: string) => string;
  onOpenTicket: (projectId: string, ticketId: string) => void;
  onOpenRun: (entry: QueueEntry) => void;
}) {
  return (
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
        <DashboardTile
          label="Käynnissä"
          value={`${view.running.length} / ${capacity}`}
          hint={
            staleCount > 0
              ? `${staleCount} ei päivity (tarkista tikitys)`
              : undefined
          }
        />
        <DashboardTile label="Jonossa" value={String(view.queued.length)} />
        <DashboardTile
          label="Sinun toimenpiteet"
          value={String(attentionSorted?.length ?? 0)}
        />
        <DashboardTile
          label="Valmiit 24 h"
          value={String(stats24h?.count ?? 0)}
        />
      </SimpleGrid>

      <DashboardMachines
        machines={machines}
        titleOf={titleOf}
        onOpenRun={onOpenRun}
      />

      <DashboardLiveMetrics
        live={liveStats}
        metricsUpdatedAt={
          metricsUpdatedAt && metricsUpdatedAt > 0 ? metricsUpdatedAt : null
        }
        now={liveNow}
        llmProvider={llmProvider}
      />
      {stats24h ? <DashboardStats24h stats={stats24h} /> : null}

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
            Kuukausibudjetti on käytetty: jonossa olevat ajot eivät käynnisty
            ennen budjetin nostoa.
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
              onOpen={onOpenRun}
            />
            <RunQueueSection
              title="Jono"
              empty="Jono on tyhjä."
              entries={view.queued}
              titleOf={titleOf}
              projectName={projectName}
              onOpen={onOpenRun}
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
                      onOpen={() => onOpenTicket(ticket.projectId, ticket.id)}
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
                      onOpen={() => onOpenTicket(run.projectId, run.ticketId)}
                    />
                  ))}
                </Stack>
              )}
            </Box>
          </Stack>
        </GridItem>
      </Grid>
    </Stack>
  );
}
