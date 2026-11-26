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
  NativeSelect,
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
  LuUndo2,
  LuCircleCheck,
  LuGithub,
  LuEllipsis,
  LuInbox,
  LuExternalLink,
  LuGitMerge,
  LuPencil,
  LuPlay,
  LuSend,
  LuSquare,
  LuTrash2,
} from 'react-icons/lu';
import type { Priority, Project, Ticket } from '@shared/types';
import { STATUS_COLOR, STATUS_LABEL, isQueued, timeAgo } from '@/lib/board';
import {
  deleteTicket,
  updateTicket,
  useComments,
  useRuns,
} from '@/lib/firestore';
import { api } from '@/lib/apiClient';
import { toaster } from '@/components/ui/toaster-instance';
import { Markdown } from '@/components/Markdown';
import { ReviewPanel } from '@/components/ReviewPanel';
import { AddImagesButton, TicketImages } from '@/components/Attachments';
import {
  deleteAttachment,
  imageFiles,
  uploadAttachment,
} from '@/lib/attachments';
import { RunLog } from '@/components/RunLog';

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
      toaster.error({
        title: 'Lähetys epäonnistui',
        description: String(error),
      });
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
            {AUTHOR_LABEL[comment.author]} ·{' '}
            {new Date(comment.createdAt).toLocaleString('fi-FI')}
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

function Images({ ticket, locked }: { ticket: Ticket; locked: boolean }) {
  const [uploading, setUploading] = useState(0);
  const attachments = ticket.attachments ?? [];

  const upload = async (files: File[]) => {
    setUploading(n => n + files.length);
    for (const file of files) {
      try {
        await uploadAttachment(ticket.id, file);
      } catch (error) {
        toaster.error({
          title: 'Kuvan lataus epäonnistui',
          description: error instanceof Error ? error.message : undefined,
        });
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
        const { files } = imageFiles(e.clipboardData?.files);
        if (files.length && !locked) {
          e.preventDefault();
          void upload(files);
        }
      }}
      onDragOver={e => e.preventDefault()}
      onDrop={e => {
        const { files } = imageFiles(e.dataTransfer?.files);
        if (files.length && !locked) {
          e.preventDefault();
          void upload(files);
        }
      }}
    >
      <HStack justify="space-between">
        <Text fontSize="sm" fontWeight="semibold">
          Kuvat {attachments.length ? `(${attachments.length})` : ''}
        </Text>
        {!locked ? (
          <AddImagesButton onFiles={files => void upload(files)} />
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
                if (window.confirm('Poistetaanko kuva?')) {
                  void deleteAttachment(ticket.id, attachment.id);
                }
              }
        }
      />
      {attachments.length === 0 && uploading === 0 ? (
        <Text fontSize="xs" color="fg.subtle">
          Kuvakaappaukset ja luonnokset auttavat agenttia. Liitä kuva
          leikepöydältä tai raahaa se tähän.
        </Text>
      ) : null}
    </Stack>
  );
}

function Runs({ ticket }: { ticket: Ticket }) {
  const runs = useRuns(ticket.id);
  if (runs === null) return null;
  if (runs.length === 0) {
    return (
      <Text fontSize="sm" color="fg.subtle">
        Agenttia ei ole vielä ajettu.
      </Text>
    );
  }
  return (
    <Stack gap={6}>
      {runs.map(run => (
        <RunLog key={run.id} run={run} />
      ))}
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
  onDone,
}: {
  ticket: Ticket;
  repo: string;
  onDone: () => void;
}) {
  const [draft, setDraft] = useState<EditorDraft>({
    title: ticket.title,
    description: ticket.description,
    priority: ticket.priority,
  });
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
      });
      setBeforeRefine(draft);
      setDraft(result);
    } catch (error) {
      toaster.error({
        title: 'Hionta epäonnistui',
        description: error instanceof Error ? error.message : undefined,
      });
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
      <HStack justify="space-between" flexWrap="wrap" gap={2}>
        <HStack gap={2}>
          <NativeSelect.Root size="sm" width="36">
            <NativeSelect.Field
              aria-label="Prioriteetti"
              value={draft.priority}
              onChange={e => set({ priority: e.target.value as Priority })}
            >
              <option value="high">Kiireellinen</option>
              <option value="normal">Normaali</option>
              <option value="low">Matala</option>
            </NativeSelect.Field>
            <NativeSelect.Indicator />
          </NativeSelect.Root>
          {beforeRefine ? (
            <Button
              size="sm"
              variant="ghost"
              onClick={() => {
                setDraft(beforeRefine);
                setBeforeRefine(null);
              }}
            >
              <LuUndo2 /> Kumoa hionta
            </Button>
          ) : null}
        </HStack>
        <Button
          size="sm"
          variant="outline"
          onClick={refine}
          loading={refining}
          loadingText="Claude hioo…"
        >
          <LuSparkles /> Hio Claudella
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

export function TicketDrawer({
  ticket,
  project,
  projects,
  onClose,
}: {
  ticket: Ticket | null;
  project: Project | null;
  projects: Project[];
  onClose: () => void;
}) {
  const [editing, setEditing] = useState(false);
  const [action, setAction] = useState<string | null>(null);
  const [tab, setTab] = useState('details');
  const contentRef = useRef<HTMLDivElement>(null);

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
      toaster.error({
        title: 'Toiminto epäonnistui',
        description: error instanceof Error ? error.message : undefined,
      });
    } finally {
      setAction(null);
    }
  };

  const queued = ticket ? isQueued(ticket) : false;
  const active = ticket?.status === 'in_progress' || queued;
  const canStart =
    ticket &&
    !queued &&
    ['backlog', 'todo', 'failed', 'review', 'done'].includes(ticket.status);
  const comments = useComments(ticket?.id ?? '_');
  const runs = useRuns(ticket?.id ?? '_');

  const otherProjects = projects.filter(p => p.id !== ticket?.projectId);
  const canChangeProject =
    ticket !== null &&
    !active &&
    ticket.status !== 'needs_input' &&
    !ticket.branch &&
    !ticket.prNumber;

  const changeProject = (target: Project) => {
    if (!ticket) return;
    void run(
      'project',
      async () => {
        await updateTicket(ticket.id, { projectId: target.id });
        onClose();
      },
      `Siirretty projektiin ${target.name}`
    );
  };

  const move = (status: 'backlog' | 'todo' | 'done') => {
    if (!ticket) return;
    if (status === 'todo') {
      void run(
        'start',
        () => api(`/api/tickets/${ticket.id}/start`, {}),
        'Lisätty agentin jonoon'
      );
    } else {
      void run('move', () =>
        updateTicket(ticket.id, { status, order: Date.now() })
      );
    }
  };

  return (
    <Drawer.Root
      open={ticket !== null}
      initialFocusEl={() => contentRef.current}
      onOpenChange={e => {
        if (!e.open) {
          setEditing(false);
          setTab('details');
          onClose();
        }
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
              <>
                <Drawer.Header pr={12}>
                  <Stack gap={2}>
                    <TicketMeta ticket={ticket} queued={queued} />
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
                  <HStack gap={2} mb={4}>
                    {canStart ? (
                      <Button
                        flex={{ base: 1, md: 'initial' }}
                        colorPalette="purple"
                        loading={action === 'start'}
                        onClick={() => move('todo')}
                      >
                        <LuPlay />
                        {['failed', 'review', 'done'].includes(ticket.status)
                          ? 'Aja agentti uudelleen'
                          : 'Käynnistä agentti'}
                      </Button>
                    ) : null}
                    {active || ticket.status === 'needs_input' ? (
                      <Button
                        flex={{ base: 1, md: 'initial' }}
                        variant="outline"
                        loading={action === 'cancel'}
                        onClick={() =>
                          run('cancel', () =>
                            api(`/api/tickets/${ticket.id}/cancel`, {})
                          )
                        }
                      >
                        <LuSquare /> Pysäytä agentti
                      </Button>
                    ) : null}
                    {ticket.status === 'review' && ticket.prNumber ? (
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
                      <IconButton
                        aria-label="Muokkaa"
                        variant="outline"
                        onClick={() => setEditing(true)}
                      >
                        <LuPencil />
                      </IconButton>
                    ) : null}
                    <Menu.Root positioning={{ placement: 'bottom-end' }}>
                      <Menu.Trigger asChild>
                        <IconButton
                          aria-label="Lisää toimintoja"
                          variant="outline"
                        >
                          <LuEllipsis />
                        </IconButton>
                      </Menu.Trigger>
                      <Portal>
                        <Menu.Positioner>
                          <Menu.Content minW="56">
                            {!active && ticket.status !== 'needs_input' ? (
                              <Menu.ItemGroup>
                                <Menu.ItemGroupLabel>
                                  Siirrä
                                </Menu.ItemGroupLabel>
                                {ticket.status !== 'backlog' ? (
                                  <Menu.Item
                                    value="backlog"
                                    onClick={() => move('backlog')}
                                  >
                                    <LuInbox /> Backlogiin
                                  </Menu.Item>
                                ) : null}
                                <Menu.Item
                                  value="todo"
                                  onClick={() => move('todo')}
                                >
                                  <LuPlay /> Todoon – agentti aloittaa
                                </Menu.Item>
                                {ticket.status !== 'done' ? (
                                  <Menu.Item
                                    value="done"
                                    onClick={() => move('done')}
                                  >
                                    <LuCircleCheck /> Valmiiksi
                                  </Menu.Item>
                                ) : null}
                              </Menu.ItemGroup>
                            ) : null}
                            {ticket.prUrl ? (
                              <Menu.Item value="pr" asChild>
                                <a
                                  href={ticket.prUrl}
                                  target="_blank"
                                  rel="noreferrer"
                                >
                                  <LuExternalLink /> Avaa PR GitHubissa
                                </a>
                              </Menu.Item>
                            ) : null}
                            {canChangeProject && otherProjects.length > 0 ? (
                              <Menu.ItemGroup>
                                <Menu.ItemGroupLabel>
                                  Siirrä projektiin
                                </Menu.ItemGroupLabel>
                                {otherProjects.map(p => (
                                  <Menu.Item
                                    key={p.id}
                                    value={`project:${p.id}`}
                                    onClick={() => changeProject(p)}
                                  >
                                    <LuGithub /> {p.name}
                                  </Menu.Item>
                                ))}
                              </Menu.ItemGroup>
                            ) : null}
                            <Menu.Separator />
                            <Menu.Item
                              value="delete"
                              color="fg.error"
                              disabled={active}
                              onClick={async () => {
                                if (!window.confirm('Poistetaanko tiketti?'))
                                  return;
                                await Promise.all(
                                  (ticket.attachments ?? []).map(a =>
                                    deleteAttachment(ticket.id, a.id)
                                  )
                                );
                                await deleteTicket(ticket.id);
                                onClose();
                              }}
                            >
                              <LuTrash2 /> Poista tiketti
                            </Menu.Item>
                          </Menu.Content>
                        </Menu.Positioner>
                      </Portal>
                    </Menu.Root>
                  </HStack>

                  <Tabs.Root
                    value={tab}
                    onValueChange={e => setTab(e.value)}
                    size="sm"
                    variant="line"
                  >
                    <Tabs.List>
                      <Tabs.Trigger value="details">Kuvaus</Tabs.Trigger>
                      <Tabs.Trigger value="comments">
                        Keskustelu
                        {comments?.length ? (
                          <Badge size="xs">{comments.length}</Badge>
                        ) : null}
                      </Tabs.Trigger>
                      <Tabs.Trigger value="runs">
                        Agenttiajot
                        {runs?.length ? (
                          <Badge size="xs">{runs.length}</Badge>
                        ) : null}
                      </Tabs.Trigger>
                    </Tabs.List>
                    <Tabs.Content value="details">
                      {ticket.review ? (
                        <ReviewPanel review={ticket.review} />
                      ) : null}
                      {editing ? (
                        <Editor
                          ticket={ticket}
                          repo={project?.repoFullName ?? ''}
                          onDone={() => setEditing(false)}
                        />
                      ) : ticket.description ? (
                        <Markdown>{ticket.description}</Markdown>
                      ) : (
                        <Text fontSize="sm" color="fg.subtle">
                          Ei kuvausta.
                        </Text>
                      )}
                      <Images ticket={ticket} locked={active} />
                      <Separator my={6} />
                      <HStack
                        justify="space-between"
                        fontSize="xs"
                        color="fg.muted"
                      >
                        <Text>
                          {project?.repoFullName}
                          {ticket.branch ? ` · ${ticket.branch}` : ''}
                        </Text>
                      </HStack>
                    </Tabs.Content>
                    <Tabs.Content value="comments">
                      <Comments ticket={ticket} />
                    </Tabs.Content>
                    <Tabs.Content value="runs">
                      <Runs ticket={ticket} />
                    </Tabs.Content>
                  </Tabs.Root>
                </Drawer.Body>
              </>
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
