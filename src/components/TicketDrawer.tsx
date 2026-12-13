'use client';

import { useRef, useState } from 'react';
import {
  Badge,
  Box,
  Button,
  CloseButton,
  Drawer,
  HStack,
  IconButton,
  Input,
  Menu,
  Portal,
  Separator,
  Spinner,
  Stack,
  Tabs,
  Text,
  Textarea,
} from '@chakra-ui/react';
import {
  LuCircleX,
  LuGitPullRequest,
  LuSparkles,
  LuCircleCheck,
  LuGithub,
  LuEllipsis,
  LuInbox,
  LuExternalLink,
  LuGitMerge,
  LuPencil,
  LuPlay,
  LuRotateCcw,
  LuSend,
  LuSplit,
  LuSquare,
  LuTrash2,
} from 'react-icons/lu';
import { keptReferenceRepos } from '@shared/referenceRepos';
import type {
  Priority,
  Project,
  Run,
  Ticket,
  TicketAttachment,
  TicketDraft,
} from '@shared/types';
import { SplitTicketDialog } from '@/components/SplitTicketDialog';
import { TicketRunTarget } from '@/components/TicketRunTarget';
import { DraftOptions } from '@/components/DraftOptions';
import { ReferenceReposField } from '@/components/ReferenceReposField';
import {
  STATUS_COLOR,
  STATUS_LABEL,
  formatDateTime,
  isQueued,
  testGateVisible,
  timeAgo,
} from '@/lib/board';
import {
  updateTicket,
  useComments,
  useRun,
  useRuns,
  useTickets,
} from '@/lib/firestore';
import { api } from '@/lib/apiClient';
import { toaster } from '@/components/ui/toaster-instance';
import { showError } from '@/lib/notify';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { Markdown } from '@/components/Markdown';
import { ReviewPanel } from '@/components/ReviewPanel';
import { TestGatePanel } from '@/components/TestGatePanel';
import { RiskPanel } from '@/components/RiskPanel';
import { AddFilesButton, TicketImages } from '@/components/Attachments';
import {
  deleteAttachment,
  attachableFiles,
  uploadAttachment,
} from '@/lib/attachments';
import { RunHistory } from '@/components/RunLog';
import { Blockers } from '@/components/Blockers';
import { SplitTicketLinks } from '@/components/SplitTicketLinks';
import { SplitChainRisk } from '@/components/SplitChainRisk';
import { chainRisk } from '@shared/splitChain';
import { TicketProgress } from '@/components/TicketProgress';
import { TicketActiveRunBanner } from '@/components/TicketActiveRunBanner';
import { RiskAssessingBanner } from '@/components/RiskAssessingBanner';

const CI_LABEL = {
  none: 'Ei CI:tä',
  pending: 'CI käynnissä',
  success: 'CI ok',
  failure: 'CI epäonnistui',
} as const;

const CI_ICON = {
  none: null,
  pending: <Spinner size="xs" />,
  success: <LuCircleCheck />,
  failure: <LuCircleX />,
} as const;

const CI_COLOR = {
  none: 'gray',
  pending: 'yellow',
  success: 'green',
  failure: 'red',
} as const;

/** Status, priority and PR/CI as one row of matching chips. */
function TicketMeta({ ticket, queued }: { ticket: Ticket; queued: boolean }) {
  const status = queued ? 'Jonossa' : STATUS_LABEL[ticket.status];
  const color = queued ? 'cyan' : STATUS_COLOR[ticket.status];
  return (
    <HStack gap={1.5} flexWrap="wrap">
      <Badge size="md" variant="subtle" colorPalette={color} gap={1.5}>
        <Box boxSize="6px" borderRadius="full" bg={`${color}.solid`} />
        {status}
      </Badge>
      <TicketRunTarget ticket={ticket} />
      {ticket.priority !== 'normal' ? (
        <Badge
          size="md"
          variant="subtle"
          colorPalette={ticket.priority === 'high' ? 'red' : 'gray'}
        >
          {ticket.priority === 'high' ? 'Kiireellinen' : 'Matala prioriteetti'}
        </Badge>
      ) : null}
      {ticket.prUrl && ticket.prNumber ? (
        <Badge
          asChild
          size="md"
          variant="subtle"
          colorPalette={CI_COLOR[ticket.ciState]}
          gap={1.5}
          title={`${CI_LABEL[ticket.ciState]} – avaa GitHubissa`}
          _hover={{ textDecoration: 'underline' }}
        >
          <a href={ticket.prUrl} target="_blank" rel="noreferrer">
            <LuGitPullRequest />
            PR #{ticket.prNumber}
            {CI_ICON[ticket.ciState] ? (
              <>
                <Box as="span" opacity={0.5}>
                  ·
                </Box>
                {CI_ICON[ticket.ciState]}
                {CI_LABEL[ticket.ciState]}
              </>
            ) : null}
          </a>
        </Badge>
      ) : null}
    </HStack>
  );
}

const AUTHOR_LABEL = {
  user: 'Sinä',
  agent: 'Agentti',
  system: 'Kancode',
} as const;

function Comments({ ticket }: { ticket: Ticket }) {
  const comments = useComments(ticket.id);
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);

  const send = async () => {
    if (!text.trim()) return;
    setSending(true);
    try {
      const result = await api<{ resumed: boolean }>(
        `/api/tickets/${ticket.id}/answer`,
        {
          body: text,
        }
      );
      setText('');
      if (result.resumed) toaster.success({ title: 'Agentti jatkaa työtä' });
    } catch (error) {
      showError('Lähetys epäonnistui', error);
    } finally {
      setSending(false);
    }
  };

  return (
    <Stack gap={3}>
      {comments?.length === 0 ? (
        <Text fontSize="sm" color="fg.subtle">
          Ei kommentteja.
        </Text>
      ) : null}
      {comments?.map(comment => (
        <Box
          key={comment.id}
          bg={
            comment.author === 'user'
              ? 'purple.subtle'
              : comment.author === 'agent'
                ? 'bg.muted'
                : 'transparent'
          }
          borderWidth={comment.author === 'system' ? '1px' : 0}
          borderColor="border"
          borderRadius="lg"
          px={3}
          py={2}
        >
          <Text fontSize="xs" color="fg.muted" mb={1}>
            {AUTHOR_LABEL[comment.author]} · {formatDateTime(comment.createdAt)}
          </Text>
          <Markdown>{comment.body}</Markdown>
        </Box>
      ))}
      <Stack gap={2}>
        <Textarea
          value={text}
          onChange={e => setText(e.target.value)}
          placeholder={
            ticket.status === 'needs_input'
              ? 'Vastaa agentin kysymykseen…'
              : 'Kirjoita kommentti…'
          }
          autoresize
          minH="80px"
        />
        <Button
          alignSelf="flex-end"
          size="sm"
          colorPalette="purple"
          onClick={send}
          loading={sending}
        >
          <LuSend />{' '}
          {ticket.status === 'needs_input' ? 'Vastaa ja jatka' : 'Lähetä'}
        </Button>
      </Stack>
    </Stack>
  );
}

function AttachmentsSection({
  ticket,
  locked,
}: {
  ticket: Ticket;
  locked: boolean;
}) {
  const [uploading, setUploading] = useState(0);
  const [removing, setRemoving] = useState<TicketAttachment | null>(null);
  const attachments = ticket.attachments ?? [];

  const upload = async (files: File[]) => {
    setUploading(n => n + files.length);
    for (const file of files) {
      try {
        // Uploaded one by one so the ticket keeps the files in order.
        // react-doctor-disable-next-line react-doctor/async-await-in-loop
        await uploadAttachment(ticket.id, file);
      } catch (error) {
        showError('Liitteen lataus epäonnistui', error);
      } finally {
        setUploading(n => n - 1);
      }
    }
  };

  return (
    <Stack
      gap={2}
      mt={6}
      onPaste={e => {
        const { files } = attachableFiles(e.clipboardData?.files);
        if (files.length && !locked) {
          e.preventDefault();
          void upload(files);
        }
      }}
      onDragOver={e => e.preventDefault()}
      onDrop={e => {
        const { files } = attachableFiles(e.dataTransfer?.files);
        if (files.length && !locked) {
          e.preventDefault();
          void upload(files);
        }
      }}
    >
      <HStack justify="space-between">
        <Text fontSize="sm" fontWeight="semibold">
          Liitteet {attachments.length ? `(${attachments.length})` : ''}
        </Text>
        {!locked ? (
          <AddFilesButton onFiles={files => void upload(files)} />
        ) : null}
      </HStack>
      <TicketImages
        ticketId={ticket.id}
        attachments={attachments}
        uploading={uploading}
        onRemove={
          locked
            ? undefined
            : attachment => {
                setRemoving(attachment);
              }
        }
      />
      <ConfirmDialog
        open={removing !== null}
        title="Poistetaanko liite?"
        description={removing?.name}
        onConfirm={() => {
          const attachment = removing;
          setRemoving(null);
          if (!attachment) return;
          deleteAttachment(ticket.id, attachment.id).catch(error =>
            showError('Liitteen poisto epäonnistui', error)
          );
        }}
        onCancel={() => setRemoving(null)}
      />
      {attachments.length === 0 && uploading === 0 ? (
        <Text fontSize="xs" color="fg.subtle">
          Kuvakaappaukset, luonnokset, PDF:t ja lokit auttavat agenttia. Liitä
          kuva leikepöydältä tai raahaa tiedosto tähän.
        </Text>
      ) : null}
    </Stack>
  );
}

interface EditorDraft {
  title: string;
  description: string;
  priority: Priority;
}

function Editor({
  ticket,
  repo,
  projects,
  onDone,
}: {
  ticket: Ticket;
  repo: string;
  projects: Project[];
  onDone: () => void;
}) {
  const [draft, setDraft] = useState<EditorDraft>({
    title: ticket.title,
    description: ticket.description,
    priority: ticket.priority,
  });
  const [referenceRepos, setReferenceRepos] = useState<string[]>(
    ticket.referenceRepos ?? []
  );
  const [beforeRefine, setBeforeRefine] = useState<EditorDraft | null>(null);
  const [refining, setRefining] = useState(false);
  const [saving, setSaving] = useState(false);
  const set = (patch: Partial<EditorDraft>) =>
    setDraft(d => ({ ...d, ...patch }));

  const refine = async () => {
    setRefining(true);
    try {
      const result = await api<EditorDraft>('/api/tickets/refine', {
        title: draft.title || ticket.title,
        description: draft.description,
        repo,
        projectId: ticket.projectId,
      });
      setBeforeRefine(draft);
      setDraft(result);
    } catch (error) {
      showError('Hionta epäonnistui', error);
    } finally {
      setRefining(false);
    }
  };

  const save = async () => {
    setSaving(true);
    try {
      await updateTicket(ticket.id, {
        title: draft.title.trim() || ticket.title,
        description: draft.description,
        priority: draft.priority,
        referenceRepos: keptReferenceRepos(
          referenceRepos,
          projects,
          ticket.projectId
        ),
      });
      onDone();
    } finally {
      setSaving(false);
    }
  };

  return (
    <Stack
      gap={3}
      onKeyDown={e => {
        if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
          e.preventDefault();
          void save();
        }
      }}
    >
      <Input
        value={draft.title}
        onChange={e => set({ title: e.target.value })}
        fontWeight="medium"
        aria-label="Otsikko"
      />
      <Textarea
        value={draft.description}
        onChange={e => set({ description: e.target.value })}
        minH="240px"
        maxH="55dvh"
        autoresize
        fontSize="sm"
        aria-label="Kuvaus"
        placeholder="Kuvaus (markdown)"
      />
      <ReferenceReposField
        projects={projects}
        currentProjectId={ticket.projectId}
        value={referenceRepos}
        onChange={setReferenceRepos}
      />
      <HStack justify="space-between" flexWrap="wrap" gap={2}>
        <DraftOptions
          priority={draft.priority}
          onPriority={priority => set({ priority })}
          onUndoRefine={
            beforeRefine
              ? () => {
                  setDraft(beforeRefine);
                  setBeforeRefine(null);
                }
              : null
          }
        />
        <Button
          size="sm"
          variant="outline"
          onClick={refine}
          loading={refining}
          loadingText="AI hioo…"
        >
          <LuSparkles /> Hio AI:lla
        </Button>
      </HStack>
      <HStack justify="flex-end" pt={1}>
        <Button variant="ghost" size="sm" onClick={onDone}>
          Peruuta
        </Button>
        <Button
          colorPalette="purple"
          size="sm"
          onClick={save}
          loading={saving}
          disabled={refining}
        >
          Tallenna
        </Button>
      </HStack>
    </Stack>
  );
}

/** Runs a ticket action, tracking which one is busy and toasting errors. */
function useTicketAction() {
  const [action, setAction] = useState<string | null>(null);
  const run = async (
    name: string,
    fn: () => Promise<unknown>,
    success?: string
  ) => {
    setAction(name);
    try {
      await fn();
      if (success) toaster.success({ title: success });
    } catch (error) {
      showError('Toiminto epäonnistui', error);
    } finally {
      setAction(null);
    }
  };
  return { action, run };
}

type TicketAction = ReturnType<typeof useTicketAction>['run'];

const RERUN_STATUSES: Ticket['status'][] = ['failed', 'review', 'done'];
const STARTABLE_STATUSES: Ticket['status'][] = [
  'backlog',
  'todo',
  ...RERUN_STATUSES,
];
const CONTINUE_STATUSES: Ticket['status'][] = ['backlog', 'todo', 'failed'];

/** Prior work exists: continuation should not wipe branch or retries. */
function ticketHasContinuableWork(ticket: Ticket): boolean {
  return Boolean(
    ticket.branch ||
    (ticket.attempts ?? 0) > 0 ||
    (ticket.ollamaAutoRetries ?? 0) > 0 ||
    ticket.risk
  );
}

function ticketIsSplitParent(ticket: Ticket): boolean {
  return (ticket.splitIntoTicketIds?.length ?? 0) > 0;
}

/** Moves a ticket to a column; Todo queues the agent. */
function moveTicket(
  run: TicketAction,
  ticket: Ticket,
  status: 'backlog' | 'todo' | 'done'
) {
  if (status === 'todo') {
    void run('start', async () => {
      const { runId } = await api<{ runId: string | null }>(
        `/api/tickets/${ticket.id}/start`,
        {}
      );
      toaster.success({
        title: runId ? 'Lisätty agentin jonoon' : 'Odottaa riippuvuuksia',
      });
    });
  } else {
    void run('move', () => api(`/api/tickets/${ticket.id}/status`, { status }));
  }
}

function MoveItems({ ticket, run }: { ticket: Ticket; run: TicketAction }) {
  return (
    <Menu.ItemGroup>
      <Menu.ItemGroupLabel>Siirrä</Menu.ItemGroupLabel>
      {ticket.status !== 'backlog' ? (
        <Menu.Item
          value="backlog"
          onClick={() => moveTicket(run, ticket, 'backlog')}
        >
          <LuInbox /> Backlogiin
        </Menu.Item>
      ) : null}
      <Menu.Item value="todo" onClick={() => moveTicket(run, ticket, 'todo')}>
        <LuPlay /> Todoon – agentti aloittaa
      </Menu.Item>
      {ticket.status !== 'done' ? (
        <Menu.Item value="done" onClick={() => moveTicket(run, ticket, 'done')}>
          <LuCircleCheck /> Valmiiksi
        </Menu.Item>
      ) : null}
    </Menu.ItemGroup>
  );
}

function ProjectItems({
  ticket,
  projects,
  run,
  onClose,
}: {
  ticket: Ticket;
  projects: Project[];
  run: TicketAction;
  onClose: () => void;
}) {
  const changeProject = (target: Project) =>
    void run(
      'project',
      async () => {
        await updateTicket(ticket.id, { projectId: target.id });
        onClose();
      },
      `Siirretty projektiin ${target.name}`
    );
  return (
    <Menu.ItemGroup>
      <Menu.ItemGroupLabel>Siirrä projektiin</Menu.ItemGroupLabel>
      {projects.map(p => (
        <Menu.Item
          key={p.id}
          value={`project:${p.id}`}
          onClick={() => changeProject(p)}
        >
          <LuGithub /> {p.name}
        </Menu.Item>
      ))}
    </Menu.ItemGroup>
  );
}

/** The "…" menu: move, open the PR, change project, delete. */
function MoreMenu({
  ticket,
  projects,
  active,
  run,
  onClose,
  onSplit,
}: {
  ticket: Ticket;
  projects: Project[];
  active: boolean;
  run: TicketAction;
  onClose: () => void;
  onSplit: () => void;
}) {
  const idle =
    !active &&
    ticket.status !== 'needs_input' &&
    ticket.status !== 'needs_approval';
  const otherProjects = projects.filter(p => p.id !== ticket.projectId);
  const canChangeProject =
    idle &&
    !ticket.branch &&
    !ticket.prNumber &&
    !ticket.blockedBy?.length &&
    otherProjects.length > 0;
  const [confirmOpen, setConfirmOpen] = useState(false);

  const unmerged =
    ticket.status !== 'done' && (ticket.prNumber || ticket.branch);

  const remove = () => {
    setConfirmOpen(false);
    void run('delete', async () => {
      await api(`/api/tickets/${ticket.id}`, undefined, 'DELETE');
      onClose();
    });
  };

  return (
    <Menu.Root positioning={{ placement: 'bottom-end' }}>
      <Menu.Trigger asChild>
        <IconButton aria-label="Lisää toimintoja" variant="outline">
          <LuEllipsis />
        </IconButton>
      </Menu.Trigger>
      <Portal>
        <Menu.Positioner>
          <Menu.Content minW="56">
            {idle ? <MoveItems ticket={ticket} run={run} /> : null}
            {ticket.prUrl ? (
              <Menu.Item value="pr" asChild>
                <a href={ticket.prUrl} target="_blank" rel="noreferrer">
                  <LuExternalLink /> Avaa PR GitHubissa
                </a>
              </Menu.Item>
            ) : null}
            {idle && !ticket.prNumber ? (
              <Menu.Item value="split" onClick={onSplit}>
                <LuSplit /> Pilko pienemmiksi
              </Menu.Item>
            ) : null}
            {canChangeProject ? (
              <ProjectItems
                ticket={ticket}
                projects={otherProjects}
                run={run}
                onClose={onClose}
              />
            ) : null}
            <Menu.Separator />
            <Menu.Item
              value="delete"
              color="fg.error"
              disabled={active}
              onClick={() => setConfirmOpen(true)}
            >
              <LuTrash2 /> Poista tiketti
            </Menu.Item>
          </Menu.Content>
        </Menu.Positioner>
      </Portal>
      <ConfirmDialog
        open={confirmOpen}
        title="Poistetaanko tiketti?"
        description={
          unmerged
            ? 'Sen avoin PR suljetaan ja haara poistetaan GitHubista.'
            : undefined
        }
        onConfirm={remove}
        onCancel={() => setConfirmOpen(false)}
      />
    </Menu.Root>
  );
}

/**
 * Splitting a ticket: opening asks Claude for a proposal right away, and
 * the dialog shows it when it arrives. Each opening gets a new key.
 */
function useSplit(ticketId: string) {
  const [state, setState] = useState<{
    open: boolean;
    key: number;
    drafts: TicketDraft[] | null;
  }>({ open: false, key: 0, drafts: null });

  const start = () => {
    const key = state.key + 1;
    setState({ open: true, key, drafts: null });
    api<{ tickets: TicketDraft[] }>(`/api/tickets/${ticketId}/split`, {})
      .then(({ tickets }) =>
        // Ignore a proposal for a dialog that was closed or reopened.
        setState(s => (s.key === key ? { ...s, drafts: tickets } : s))
      )
      .catch(error => {
        showError('Pilkkominen epäonnistui', error);
        setState(s => (s.key === key ? { ...s, open: false } : s));
      });
  };
  const close = () => setState(s => ({ ...s, open: false }));
  return { ...state, start, close };
}

/** "Continue" (keeps branch and risk) and "start" / "start over". */
function StartButtons({
  ticket,
  action,
  run,
}: {
  ticket: Ticket;
  action: string | null;
  run: ReturnType<typeof useTicketAction>['run'];
}) {
  const canStart =
    !ticketIsSplitParent(ticket) &&
    !isQueued(ticket) &&
    STARTABLE_STATUSES.includes(ticket.status);
  if (!canStart) return null;
  const canContinue =
    CONTINUE_STATUSES.includes(ticket.status) &&
    ticketHasContinuableWork(ticket);
  const startLabel = canContinue
    ? 'Aloita alusta'
    : RERUN_STATUSES.includes(ticket.status)
      ? 'Aja agentti uudelleen'
      : 'Käynnistä agentti';
  return (
    <>
      {canContinue ? (
        <Button
          flex={{ base: 1, md: 'initial' }}
          colorPalette="purple"
          loading={action === 'continue'}
          onClick={() =>
            run('continue', async () => {
              const { runId } = await api<{ runId: string | null }>(
                `/api/tickets/${ticket.id}/continue`,
                {}
              );
              toaster.success({
                title: runId ? 'Jatko lisätty jonoon' : 'Odottaa riippuvuuksia',
              });
            })
          }
        >
          <LuPlay />
          Jatka agentti
        </Button>
      ) : null}
      <Button
        flex={{ base: 1, md: 'initial' }}
        colorPalette={canContinue ? undefined : 'purple'}
        variant={canContinue ? 'outline' : 'solid'}
        loading={action === 'start'}
        onClick={() => moveTicket(run, ticket, 'todo')}
      >
        {canContinue ? <LuRotateCcw /> : <LuPlay />}
        {startLabel}
      </Button>
    </>
  );
}

/** Start / stop / merge / edit buttons and the "…" menu. */
function TicketActions({
  ticket,
  projects,
  editing,
  onEdit,
  onClose,
}: {
  ticket: Ticket;
  projects: Project[];
  editing: boolean;
  onEdit: () => void;
  onClose: () => void;
}) {
  const { action, run } = useTicketAction();
  const split = useSplit(ticket.id);
  const queued = isQueued(ticket);
  const active = ticket.status === 'in_progress' || queued;
  const canStop =
    active ||
    ticket.status === 'needs_input' ||
    ticket.status === 'needs_approval';
  const canMerge = ticket.status === 'review' && Boolean(ticket.prNumber);

  return (
    <HStack gap={2} mb={4}>
      <StartButtons ticket={ticket} action={action} run={run} />
      {canStop ? (
        <Button
          flex={{ base: 1, md: 'initial' }}
          variant="outline"
          loading={action === 'cancel'}
          onClick={() =>
            run('cancel', () => api(`/api/tickets/${ticket.id}/cancel`, {}))
          }
        >
          <LuSquare /> Pysäytä agentti
        </Button>
      ) : null}
      {canMerge ? (
        <Button
          flex={{ base: 1, md: 'initial' }}
          variant="outline"
          colorPalette="green"
          loading={action === 'merge'}
          onClick={() =>
            run(
              'merge',
              () => api(`/api/tickets/${ticket.id}/merge`, {}),
              'Mergetty'
            )
          }
        >
          <LuGitMerge /> Merge
        </Button>
      ) : null}
      {!editing && !active ? (
        <IconButton aria-label="Muokkaa" variant="outline" onClick={onEdit}>
          <LuPencil />
        </IconButton>
      ) : null}
      <MoreMenu
        ticket={ticket}
        projects={projects}
        active={active}
        run={run}
        onClose={onClose}
        onSplit={split.start}
      />
      <SplitTicketDialog
        key={split.key}
        ticket={ticket}
        open={split.open}
        drafts={split.drafts}
        onClose={split.close}
      />
    </HStack>
  );
}

function CountBadge({ count }: { count: number | undefined }) {
  return count ? <Badge size="xs">{count}</Badge> : null;
}

function ReferenceBadges({ ticket }: { ticket: Ticket }) {
  const repos = ticket.referenceRepos ?? [];
  if (repos.length === 0) return null;
  return (
    <HStack gap={1.5} flexWrap="wrap">
      {repos.map(repo => (
        <Badge key={repo} size="sm" variant="subtle">
          {repo}
        </Badge>
      ))}
    </HStack>
  );
}

/** The ticket's own risk, or the split chain's risk from the parent. */
function RiskSection({
  ticket,
  run,
  onOpenTicket,
}: {
  ticket: Ticket;
  run: Run | null;
  onOpenTicket: (ticketId: string) => void;
}) {
  const tickets = useTickets(ticket.projectId);
  const parent = ticket.splitFromTicketId
    ? (tickets ?? []).find(t => t.id === ticket.splitFromTicketId)
    : undefined;
  const assessingRisk =
    !chainRisk(ticket, parent ?? null) && run?.activity === 'risk_assessment';
  return (
    <>
      {assessingRisk ? <RiskAssessingBanner /> : null}
      {ticket.risk && !ticket.splitFromTicketId ? (
        <RiskPanel ticket={ticket} risk={ticket.risk} />
      ) : (
        <SplitChainRisk ticket={ticket} onOpenParent={onOpenTicket} />
      )}
    </>
  );
}

function Details({
  ticket,
  run,
  project,
  projects,
  editing,
  onDoneEditing,
  onOpenTicket,
}: {
  ticket: Ticket;
  run: Run | null;
  project: Project | null;
  projects: Project[];
  editing: boolean;
  onDoneEditing: () => void;
  onOpenTicket: (ticketId: string) => void;
}) {
  const active = ticket.status === 'in_progress' || isQueued(ticket);

  return (
    <>
      <RiskSection ticket={ticket} run={run} onOpenTicket={onOpenTicket} />
      {testGateVisible(ticket) && ticket.testGateHold ? (
        <TestGatePanel hold={ticket.testGateHold} />
      ) : null}
      {ticket.review ? (
        <ReviewPanel
          review={ticket.review}
          ticketId={ticket.id}
          activeRun={active}
        />
      ) : null}
      {editing ? (
        <Editor
          ticket={ticket}
          repo={project?.repoFullName ?? ''}
          projects={projects}
          onDone={onDoneEditing}
        />
      ) : ticket.description ? (
        <Markdown>{ticket.description}</Markdown>
      ) : (
        <Text fontSize="sm" color="fg.subtle">
          Ei kuvausta.
        </Text>
      )}
      {editing ? null : <ReferenceBadges ticket={ticket} />}
      <AttachmentsSection ticket={ticket} locked={active} />
      {editing ? null : (
        <SplitTicketLinks ticket={ticket} onOpen={onOpenTicket} />
      )}
      <Blockers ticket={ticket} locked={active} onOpenTicket={onOpenTicket} />
      <Separator my={6} />
      <Text fontSize="xs" color="fg.muted">
        {project?.repoFullName}
        {ticket.branch ? ` · ${ticket.branch}` : ''}
      </Text>
    </>
  );
}

function TicketTabs({
  ticket,
  run,
  project,
  projects,
  tab,
  onTab,
  editing,
  onDoneEditing,
  onOpenTicket,
}: {
  ticket: Ticket;
  run: Run | null;
  project: Project | null;
  projects: Project[];
  tab: string;
  onTab: (tab: string) => void;
  editing: boolean;
  onDoneEditing: () => void;
  onOpenTicket: (ticketId: string) => void;
}) {
  const comments = useComments(ticket.id);
  const runs = useRuns(ticket.id);
  return (
    <Tabs.Root
      value={tab}
      onValueChange={e => onTab(e.value)}
      size="sm"
      variant="line"
    >
      <Tabs.List>
        <Tabs.Trigger value="details">
          Kuvaus
          {ticket.status === 'needs_approval' ? (
            <Badge size="xs" colorPalette="orange" ms={1}>
              Lupa
            </Badge>
          ) : null}
        </Tabs.Trigger>
        <Tabs.Trigger value="comments">
          Keskustelu
          <CountBadge count={comments?.length} />
          {ticket.status === 'needs_input' ? (
            <Badge size="xs" colorPalette="orange" ms={1}>
              Vastaa
            </Badge>
          ) : null}
        </Tabs.Trigger>
        <Tabs.Trigger value="runs">
          Agenttiajot
          <CountBadge count={runs?.length} />
        </Tabs.Trigger>
      </Tabs.List>
      <Tabs.Content value="details">
        <Details
          ticket={ticket}
          run={run}
          project={project}
          projects={projects}
          editing={editing}
          onDoneEditing={onDoneEditing}
          onOpenTicket={onOpenTicket}
        />
      </Tabs.Content>
      <Tabs.Content value="comments">
        <Comments ticket={ticket} />
      </Tabs.Content>
      <Tabs.Content value="runs">
        <RunHistory ticketId={ticket.id} />
      </Tabs.Content>
    </Tabs.Root>
  );
}

export function TicketDrawer({
  ticket,
  project,
  projects,
  onOpenTicket,
  onClose,
}: {
  ticket: Ticket | null;
  project: Project | null;
  projects: Project[];
  onOpenTicket: (ticketId: string) => void;
  onClose: () => void;
}) {
  const contentRef = useRef<HTMLDivElement>(null);
  return (
    <Drawer.Root
      open={ticket !== null}
      initialFocusEl={() => contentRef.current}
      onOpenChange={e => {
        if (!e.open) onClose();
      }}
      placement={{ base: 'bottom', md: 'end' }}
      size={{ base: 'full', md: 'lg' }}
    >
      <Portal>
        <Drawer.Backdrop />
        <Drawer.Positioner>
          <Drawer.Content
            ref={contentRef}
            tabIndex={-1}
            outline="none"
            borderTopRadius={{ base: '2xl', md: 0 }}
            maxH={{ base: '94dvh', md: '100dvh' }}
            pb="env(safe-area-inset-bottom)"
          >
            {ticket ? (
              <TicketDrawerBody
                key={`${ticket.id}:${ticket.status === 'needs_input' || ticket.status === 'needs_approval' ? ticket.status : 'idle'}`}
                ticket={ticket}
                project={project}
                projects={projects}
                onOpenTicket={onOpenTicket}
                onClose={onClose}
              />
            ) : null}
            <Drawer.CloseTrigger asChild>
              <CloseButton size="sm" />
            </Drawer.CloseTrigger>
          </Drawer.Content>
        </Drawer.Positioner>
      </Portal>
    </Drawer.Root>
  );
}

function TicketDrawerBody({
  ticket,
  project,
  projects,
  onOpenTicket,
  onClose,
}: {
  ticket: Ticket;
  project: Project | null;
  projects: Project[];
  onOpenTicket: (ticketId: string) => void;
  onClose: () => void;
}) {
  const [editing, setEditing] = useState(false);
  const [tab, setTab] = useState(() =>
    ticket.status === 'needs_input' ? 'comments' : 'details'
  );
  const run = useRun(ticket.currentRunId);

  return (
    <>
      <Drawer.Header pr={12}>
        <Stack gap={2}>
          <TicketMeta ticket={ticket} queued={isQueued(ticket)} />
          <Drawer.Title fontSize="lg" lineHeight="1.35">
            {ticket.title}
          </Drawer.Title>
          <Text fontSize="xs" color="fg.muted">
            Luotu {timeAgo(ticket.createdAt)} · päivitetty{' '}
            {timeAgo(ticket.updatedAt)}
          </Text>
        </Stack>
      </Drawer.Header>
      <Drawer.Body>
        <TicketActions
          ticket={ticket}
          projects={projects}
          editing={editing}
          onEdit={() => setEditing(true)}
          onClose={onClose}
        />
        <TicketActiveRunBanner
          ticket={ticket}
          run={run}
          onOpenLog={() => setTab('runs')}
        />
        <TicketProgress ticket={ticket} activeRun={run} />
        <TicketTabs
          ticket={ticket}
          run={run}
          project={project}
          projects={projects}
          tab={tab}
          onTab={setTab}
          editing={editing}
          onDoneEditing={() => setEditing(false)}
          onOpenTicket={onOpenTicket}
        />
      </Drawer.Body>
    </>
  );
}
