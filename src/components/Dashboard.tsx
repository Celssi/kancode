'use client';

import { Box, Center, Spinner } from '@chakra-ui/react';
import {
  MAX_CONCURRENT_RUNS,
  type AppSettings,
  type Project,
} from '@shared/types';
import { useNow } from '@/hooks/useNow';
import { useDashboardData } from '@/hooks/useDashboardData';
import { runTargetFor } from '@shared/llm';
import { useDeployment } from '@/hooks/useDeployment';
import { DashboardContent } from '@/components/DashboardContent';
import { summarizeActiveRuns } from '@/lib/runHistory';
import { totalCapacity } from '@/lib/machines';
import type { QueueEntry } from '@/lib/queue';

const TICK_MS = 15_000;
const LIVE_TICK_MS = 60_000;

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
  const liveNow = useNow(LIVE_TICK_MS);
  const deployment = useDeployment();
  // This server's own limit is the cloud's only when it dispatches to Cloud Run.
  const cloudCapacity =
    deployment?.runnerExecutor === 'cloud_run'
      ? deployment.maxConcurrentRuns
      : MAX_CONCURRENT_RUNS;
  const data = useDashboardData(projects, now, cloudCapacity);

  const openRun = (entry: QueueEntry) => {
    onOpenTicket(entry.run.projectId, entry.run.ticketId);
  };

  return (
    <Box h="full" overflow="auto" px={{ base: 3, md: 6 }} py={4}>
      {data.loading || !data.view ? (
        <Center py={16}>
          <Spinner size="lg" />
        </Center>
      ) : (
        <DashboardContent
          view={data.view}
          appSettings={appSettings}
          stats24h={data.stats24h}
          machines={data.machines}
          liveStats={summarizeActiveRuns(
            data.view.running.map(entry => ({
              run: entry.run,
              elapsedMs: Math.max(0, liveNow - entry.run.startedAt),
            }))
          )}
          metricsUpdatedAt={(() => {
            const ts = Math.max(
              0,
              ...data.view.running.map(e => e.run.metricsUpdatedAt ?? 0)
            );
            return ts > 0 ? ts : null;
          })()}
          liveNow={liveNow}
          llmProvider={
            runTargetFor(appSettings) === 'local' ? 'ollama' : 'anthropic'
          }
          capacity={totalCapacity(data.machines)}
          staleCount={data.staleCount}
          attentionSorted={data.attentionSorted}
          finishedRecent={data.finishedRecent}
          titleOf={data.titleOf}
          projectName={data.projectName}
          onOpenTicket={onOpenTicket}
          onOpenRun={openRun}
        />
      )}
    </Box>
  );
}
