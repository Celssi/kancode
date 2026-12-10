'use client';

import { useMemo } from 'react';
import type { Project, Ticket } from '@shared/types';
import {
  useActiveRuns,
  useAttentionTickets,
  useLocalRunners,
  useRecentRuns,
  useTicketsById,
} from '@/lib/firestore';
import { buildMachines, type MachineView } from '@/lib/machines';
import { buildQueue, type QueueView } from '@/lib/queue';
import { summarizeFinishedRuns, type FinishedRunStats } from '@/lib/runHistory';

const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;

export function useDashboardData(
  projects: Project[],
  now: number,
  cloudCapacity: number
) {
  // The query window moves once an hour (a new query re-reads every run);
  // the exact last 24 h is cut from it in memory on every tick.
  const queryFrom = Math.floor(now / HOUR_MS) * HOUR_MS - DAY_MS;
  const runs = useActiveRuns();
  const attention = useAttentionTickets();
  const windowRuns = useRecentRuns(queryFrom);
  const recent = useMemo(
    () => windowRuns?.filter(run => run.startedAt >= now - DAY_MS) ?? null,
    [windowRuns, now]
  );
  const runners = useLocalRunners();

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

  const finishedRecent = useMemo(() => {
    if (!recent) return null;
    return recent
      .filter(run => run.finishedAt != null)
      .toSorted((a, b) => (b.finishedAt ?? 0) - (a.finishedAt ?? 0))
      .slice(0, 12);
  }, [recent]);

  const stats24h: FinishedRunStats | null = useMemo(
    () => (recent ? summarizeFinishedRuns(recent) : null),
    [recent]
  );

  const machines: MachineView[] = useMemo(
    () =>
      buildMachines({
        runners,
        running: view?.running ?? [],
        recent: recent ?? [],
        now,
        windowMs: DAY_MS,
        cloudCapacity,
      }),
    [runners, view, recent, now, cloudCapacity]
  );

  const attentionSorted = useMemo(() => {
    if (!attention) return null;
    return attention.toSorted((a, b) => b.updatedAt - a.updatedAt);
  }, [attention]);

  const loading =
    runs === null || attention === null || recent === null || view === null;

  const titleOf = (id: string) =>
    titles.get(id) ?? (tickets === null ? '…' : 'Tiketti');
  const projectName = (id: string) =>
    projectNames.get(id) ?? 'Poistettu projekti';

  return {
    loading,
    view: view as QueueView | null,
    attentionSorted: attentionSorted as Ticket[] | null,
    finishedRecent,
    stats24h,
    machines,
    titleOf,
    projectName,
    staleCount: view?.running.filter(e => e.stale).length ?? 0,
  };
}
