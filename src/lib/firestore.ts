'use client';

import { useEffect, useMemo, useState } from 'react';
import {
  addDoc,
  collection,
  doc,
  documentId,
  limit,
  limitToLast,
  onSnapshot,
  orderBy,
  query,
  updateDoc,
  where,
  type DocumentData,
  type Query,
} from 'firebase/firestore';
import { db } from '@/lib/firebase';
import type { ActiveRun } from '@/lib/queue';
import {
  APP_SETTINGS_PATH,
  RUNNERS_COLLECTION,
  newTicket,
  type AppSettings,
  type LocalRunnerStatus,
  type Project,
  type Run,
  type RunEvent,
  type Ticket,
  type TicketComment,
  type TicketStatus,
  type Priority,
} from '@shared/types';

const NO_ITEMS: never[] = [];

/** Client run view: the GitHub-token hash lives in a server-only subdocument. */
function publicRun(id: string, data: DocumentData | undefined): Run {
  const copy = data ? { ...data } : {};
  delete copy.runnerSecretHash;
  return { id, ...copy } as Run;
}

function useCollection<T>(
  q: Query<DocumentData> | null,
  key: string,
  {
    keepPrevious = false,
    mapDoc,
  }: {
    keepPrevious?: boolean;
    mapDoc?: (id: string, data: DocumentData) => T;
  } = {}
) {
  // Results are tagged with their key, so a stale list from the previous
  // query is never shown while the new one loads, unless the caller says
  // the old list is fine meanwhile (keepPrevious).
  const [result, setResult] = useState<{ key: string; items: T[] } | null>(
    null
  );
  useEffect(() => {
    if (!q) return;
    return onSnapshot(
      q,
      snap =>
        setResult({
          key,
          items: snap.docs.map(d =>
            mapDoc ? mapDoc(d.id, d.data()) : ({ id: d.id, ...d.data() } as T)
          ),
        }),
      error => {
        console.error(`Listening ${key} failed`, error);
        setResult({ key, items: [] });
      }
    );
    // The key identifies the query; the Query object changes every render.
    // eslint-disable-next-line react/exhaustive-deps, react/exhaustive-effect-dependencies
  }, [key]);
  if (!q) return NO_ITEMS as T[];
  if (result?.key === key) return result.items;
  return keepPrevious ? (result?.items ?? null) : null;
}

export function useProjects() {
  return useCollection<Project>(
    query(collection(db, 'projects'), orderBy('createdAt')),
    'projects'
  );
}

export function useTickets(projectId: string | null) {
  return useCollection<Ticket>(
    projectId
      ? query(collection(db, 'tickets'), where('projectId', '==', projectId))
      : null,
    `tickets:${projectId}`
  );
}

/** Every backlog ticket of every project, for the per-repo counts. */
export function useBacklogTickets() {
  return useCollection<Ticket>(
    query(collection(db, 'tickets'), where('status', '==', 'backlog')),
    'backlog-tickets'
  );
}

export function useComments(ticketId: string) {
  return useCollection<TicketComment>(
    query(
      collection(db, 'tickets', ticketId, 'comments'),
      orderBy('createdAt')
    ),
    `comments:${ticketId}`
  );
}

/** The ticket's runs, newest first, at most `count`. */
/** One run document, live (the ticket's currentRunId). */
export function useRun(runId: string | null | undefined): Run | null {
  const [run, setRun] = useState<Run | null>(null);
  useEffect(() => {
    if (!runId) return;
    return onSnapshot(
      doc(db, 'runs', runId),
      snap => setRun(snap.exists() ? publicRun(snap.id, snap.data()) : null),
      error => {
        console.error(`Listening run ${runId} failed`, error);
        setRun(null);
      }
    );
  }, [runId]);
  return runId ? run : null;
}

export function useRuns(ticketId: string, count = 10) {
  return useCollection<Run>(
    query(
      collection(db, 'runs'),
      where('ticketId', '==', ticketId),
      orderBy('startedAt', 'desc'),
      limit(count)
    ),
    `runs:${ticketId}:${count}`,
    { mapDoc: publicRun }
  );
}

/** Every run started since `since` (ms), newest first. */
/**
 * Runs started since `since`, live. The previous window's list stays while
 * the next one loads, so a moving window never blanks the view.
 */
export function useRecentRuns(since: number | null) {
  return useCollection<Run>(
    since === null
      ? null
      : query(
          collection(db, 'runs'),
          where('startedAt', '>=', since),
          orderBy('startedAt', 'desc')
        ),
    `recent-runs:${since}`,
    { keepPrevious: true, mapDoc: publicRun }
  );
}

/** Tickets that need a human (answer, approval, or failed). */
export function useAttentionTickets() {
  return useCollection<Ticket>(
    query(
      collection(db, 'tickets'),
      where('status', 'in', ['needs_input', 'needs_approval', 'failed'])
    ),
    'attention-tickets'
  );
}

/** All tickets from all projects, for the "all projects" board view. */
export function useAllTickets() {
  return useCollection<Ticket>(query(collection(db, 'tickets')), 'all-tickets');
}

/** Every queued or running run, oldest first. */
export function useActiveRuns() {
  return useCollection<ActiveRun>(
    query(
      collection(db, 'runs'),
      where('status', 'in', ['queued', 'running']),
      orderBy('startedAt')
    ),
    'active-runs',
    { mapDoc: (id, data) => publicRun(id, data) as ActiveRun }
  );
}

/** Firestore's limit for the values of one `in` filter. */
const IN_LIMIT = 30;

/**
 * Tickets by id, from any project, live. The ids are read in batches of 30
 * (Firestore's `in` limit), one listener per batch; null until every batch
 * has answered.
 */
export function useTicketsById(ids: string[]): Ticket[] | null {
  const key = ids.join(',');
  const [result, setResult] = useState<{
    key: string;
    parts: (Ticket[] | null)[];
  } | null>(null);
  useEffect(() => {
    if (!key) return;
    const all = key.split(',');
    const batches: string[][] = [];
    for (let i = 0; i < all.length; i += IN_LIMIT) {
      batches.push(all.slice(i, i + IN_LIMIT));
    }
    let parts: (Ticket[] | null)[] = batches.map(() => null);
    const settle = (index: number, items: Ticket[]) => {
      parts = parts.map((part, i) => (i === index ? items : part));
      setResult({ key, parts });
    };
    const unsubscribes = batches.map((batch, index) =>
      onSnapshot(
        query(collection(db, 'tickets'), where(documentId(), 'in', batch)),
        snap =>
          settle(
            index,
            snap.docs.map(d => ({ id: d.id, ...d.data() }) as Ticket)
          ),
        error => {
          console.error(`Listening tickets by id failed`, error);
          settle(index, []);
        }
      )
    );
    return () => {
      for (const unsubscribe of unsubscribes) unsubscribe();
    };
  }, [key]);
  return useMemo(() => {
    if (!key) return NO_ITEMS as Ticket[];
    if (result?.key !== key) return null;
    const loaded: Ticket[] = [];
    for (const part of result.parts) {
      if (!part) return null;
      loaded.push(...part);
    }
    return loaded;
  }, [key, result]);
}

const NO_SETTINGS: AppSettings = { monthlyBudgetUsd: null };

/** `settings/app`, live; the defaults until it exists. */
export function useAppSettings(): AppSettings {
  const [settings, setSettings] = useState<AppSettings>(NO_SETTINGS);
  useEffect(
    () =>
      onSnapshot(
        doc(db, APP_SETTINGS_PATH),
        snap =>
          setSettings({
            ...NO_SETTINGS,
            ...(snap.data() as Partial<AppSettings> | undefined),
          }),
        error => console.error('Listening settings failed', error)
      ),
    []
  );
  return settings;
}

/** Every local machine's heartbeat (`runners/*`), live; online or not. */
export function useLocalRunners(): LocalRunnerStatus[] {
  const docs = useCollection<LocalRunnerStatus & { id: string }>(
    collection(db, RUNNERS_COLLECTION),
    RUNNERS_COLLECTION
  );
  // The document id is the runner id; older heartbeats lack the field.
  return useMemo(
    () =>
      (docs ?? NO_ITEMS).map(runner => ({
        ...runner,
        runnerId: runner.runnerId ?? runner.id,
      })),
    [docs]
  );
}

export function useRunEvents(runId: string | null) {
  return useCollection<RunEvent>(
    runId
      ? query(collection(db, 'runs', runId, 'events'), orderBy('ts'))
      : null,
    `events:${runId}`
  );
}

/** The run's newest log event, live; null while loading or empty. */
export function useLatestRunEvent(runId: string | null): RunEvent | null {
  const events = useCollection<RunEvent>(
    runId
      ? query(
          collection(db, 'runs', runId, 'events'),
          orderBy('ts'),
          limitToLast(1)
        )
      : null,
    `latest-event:${runId ?? 'none'}`
  );
  return events?.[0] ?? null;
}

export async function createTicket(input: {
  projectId: string;
  title: string;
  description: string;
  priority: Priority;
  status: TicketStatus;
  referenceRepos?: string[];
}) {
  return (await addDoc(collection(db, 'tickets'), newTicket(input, Date.now())))
    .id;
}

export async function updateTicket(
  id: string,
  patch: Partial<
    Pick<
      Ticket,
      | 'title'
      | 'description'
      | 'priority'
      | 'order'
      | 'projectId'
      | 'referenceRepos'
    >
  >
) {
  await updateDoc(doc(db, 'tickets', id), { ...patch, updatedAt: Date.now() });
}

export async function updateProject(
  id: string,
  patch: Partial<
    Pick<
      Project,
      | 'name'
      | 'setupCommands'
      | 'testCommands'
      | 'mergePolicy'
      | 'agentNotes'
      | 'maxRunBudgetUsd'
      | 'maxTurns'
      | 'riskThreshold'
    >
  >
) {
  await updateDoc(doc(db, 'projects', id), patch);
}
