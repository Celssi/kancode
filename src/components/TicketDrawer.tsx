'use client';

import { useState } from 'react';
import {
  Badge,
  Box,
  Button,
  CloseButton,
  Drawer,
  HStack,
  Input,
  Link,
  NativeSelect,
  Portal,
  Separator,
  Stack,
  Tabs,
  Text,
  Textarea,
} from '@chakra-ui/react';
import {
  LuExternalLink,
  LuGitMerge,
  LuPencil,
  LuPlay,
  LuSend,
  LuSquare,
  LuTrash2,
} from 'react-icons/lu';
import type { Priority, Project, Ticket } from '@shared/types';
import { STATUS_COLOR, STATUS_LABEL } from '@/lib/board';
import { deleteTicket, updateTicket, useComments, useRuns } from '@/lib/firestore';
import { api } from '@/lib/apiClient';
import { toaster } from '@/components/ui/toaster-instance';
import { Markdown } from '@/components/Markdown';
import { RunLog } from '@/components/RunLog';

const AUTHOR_LABEL = { user: 'Sinä', agent: 'Agentti', system: 'Kancode' } as const;

function Comments({ ticket }: { ticket: Ticket }) {
  const comments = useComments(ticket.id);
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);

  const send = async () => {
    if (!text.trim()) return;
    setSending(true);
    try {
      const result = await api<{ resumed: boolean }>(`/api/tickets/${ticket.id}/answer`, {
        body: text,
      });
      setText('');
      if (result.resumed) toaster.success({ title: 'Agentti jatkaa työtä' });
    } catch (error) {
      toaster.error({ title: 'Lähetys epäonnistui', description: String(error) });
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
          bg={comment.author === 'user' ? 'purple.subtle' : comment.author === 'agent' ? 'bg.muted' : 'transparent'}
          borderWidth={comment.author === 'system' ? '1px' : 0}
          borderColor="border"
          borderRadius="lg"
          px={3}
          py={2}
        >
          <Text fontSize="xs" color="fg.muted" mb={1}>
            {AUTHOR_LABEL[comment.author]} · {new Date(comment.createdAt).toLocaleString('fi-FI')}
          </Text>
          <Markdown>{comment.body}</Markdown>
        </Box>
      ))}
      <Stack gap={2}>
        <Textarea
          value={text}
          onChange={e => setText(e.target.value)}
          placeholder={
            ticket.status === 'needs_input' ? 'Vastaa agentin kysymykseen…' : 'Kirjoita kommentti…'
          }
          autoresize
          minH="80px"
        />
        <Button alignSelf="flex-end" size="sm" colorPalette="purple" onClick={send} loading={sending}>
          <LuSend /> {ticket.status === 'needs_input' ? 'Vastaa ja jatka' : 'Lähetä'}
        </Button>
      </Stack>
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

function Editor({ ticket, onDone }: { ticket: Ticket; onDone: () => void }) {
  const [title, setTitle] = useState(ticket.title);
  const [description, setDescription] = useState(ticket.description);
  const [priority, setPriority] = useState<Priority>(ticket.priority);
  const save = async () => {
    await updateTicket(ticket.id, { title: title.trim() || ticket.title, description, priority });
    onDone();
  };
  return (
    <Stack gap={3}>
      <Input value={title} onChange={e => setTitle(e.target.value)} fontWeight="medium" />
      <NativeSelect.Root size="sm" width="40">
        <NativeSelect.Field value={priority} onChange={e => setPriority(e.target.value as Priority)}>
          <option value="high">Kiireellinen</option>
          <option value="normal">Normaali</option>
          <option value="low">Matala</option>
        </NativeSelect.Field>
        <NativeSelect.Indicator />
      </NativeSelect.Root>
      <Textarea
        value={description}
        onChange={e => setDescription(e.target.value)}
        minH="240px"
        autoresize
        fontFamily="mono"
        fontSize="sm"
      />
      <HStack justify="flex-end">
        <Button variant="ghost" size="sm" onClick={onDone}>
          Peruuta
        </Button>
        <Button colorPalette="purple" size="sm" onClick={save}>
          Tallenna
        </Button>
      </HStack>
    </Stack>
  );
}

export function TicketDrawer({
  ticket,
  project,
  onClose,
}: {
  ticket: Ticket | null;
  project: Project | null;
  onClose: () => void;
}) {
  const [editing, setEditing] = useState(false);
  const [action, setAction] = useState<string | null>(null);
  const [tab, setTab] = useState('details');

  const run = async (name: string, fn: () => Promise<unknown>, success?: string) => {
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

  const active = ticket?.status === 'in_progress';
  const canStart = ticket && ['backlog', 'todo', 'failed', 'review'].includes(ticket.status);

  return (
    <Drawer.Root
      open={ticket !== null}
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
            borderTopRadius={{ base: '2xl', md: 0 }}
            maxH={{ base: '94dvh', md: '100dvh' }}
            pb="env(safe-area-inset-bottom)"
          >
            {ticket ? (
              <>
                <Drawer.Header pr={12}>
                  <Stack gap={2}>
                    <HStack gap={2} flexWrap="wrap">
                      <Badge colorPalette={STATUS_COLOR[ticket.status]}>
                        {STATUS_LABEL[ticket.status]}
                      </Badge>
                      {ticket.prUrl ? (
                        <Link href={ticket.prUrl} target="_blank" fontSize="sm" color="purple.fg">
                          PR #{ticket.prNumber} <LuExternalLink />
                        </Link>
                      ) : null}
                      {ticket.prNumber ? (
                        <Badge
                          variant="outline"
                          colorPalette={
                            ticket.ciState === 'failure'
                              ? 'red'
                              : ticket.ciState === 'success'
                                ? 'green'
                                : 'gray'
                          }
                        >
                          CI: {ticket.ciState}
                        </Badge>
                      ) : null}
                    </HStack>
                    <Drawer.Title fontSize="lg">{ticket.title}</Drawer.Title>
                  </Stack>
                </Drawer.Header>
                <Drawer.Body>
                  <HStack gap={2} mb={4} flexWrap="wrap">
                    {canStart ? (
                      <Button
                        size="sm"
                        colorPalette="purple"
                        loading={action === 'start'}
                        onClick={() =>
                          run('start', () => api(`/api/tickets/${ticket.id}/start`, {}), 'Agentti käynnistetty')
                        }
                      >
                        <LuPlay /> {ticket.status === 'failed' || ticket.status === 'review' ? 'Aja uudelleen' : 'Käynnistä agentti'}
                      </Button>
                    ) : null}
                    {active || ticket.status === 'needs_input' ? (
                      <Button
                        size="sm"
                        variant="outline"
                        loading={action === 'cancel'}
                        onClick={() => run('cancel', () => api(`/api/tickets/${ticket.id}/cancel`, {}))}
                      >
                        <LuSquare /> Pysäytä
                      </Button>
                    ) : null}
                    {ticket.status === 'review' && ticket.prNumber ? (
                      <Button
                        size="sm"
                        variant="outline"
                        colorPalette="green"
                        loading={action === 'merge'}
                        onClick={() =>
                          run('merge', () => api(`/api/tickets/${ticket.id}/merge`, {}), 'Mergetty')
                        }
                      >
                        <LuGitMerge /> Merge
                      </Button>
                    ) : null}
                    {!editing && !active ? (
                      <Button size="sm" variant="ghost" onClick={() => setEditing(true)}>
                        <LuPencil /> Muokkaa
                      </Button>
                    ) : null}
                  </HStack>

                  <Tabs.Root value={tab} onValueChange={e => setTab(e.value)} size="sm" variant="line">
                    <Tabs.List>
                      <Tabs.Trigger value="details">Kuvaus</Tabs.Trigger>
                      <Tabs.Trigger value="comments">Keskustelu</Tabs.Trigger>
                      <Tabs.Trigger value="runs">Agenttiajot</Tabs.Trigger>
                    </Tabs.List>
                    <Tabs.Content value="details">
                      {editing ? (
                        <Editor ticket={ticket} onDone={() => setEditing(false)} />
                      ) : ticket.description ? (
                        <Markdown>{ticket.description}</Markdown>
                      ) : (
                        <Text fontSize="sm" color="fg.subtle">
                          Ei kuvausta.
                        </Text>
                      )}
                      <Separator my={6} />
                      <HStack justify="space-between" fontSize="xs" color="fg.muted">
                        <Text>
                          {project?.repoFullName}
                          {ticket.branch ? ` · ${ticket.branch}` : ''}
                        </Text>
                        <Button
                          size="xs"
                          variant="ghost"
                          colorPalette="red"
                          disabled={active}
                          onClick={async () => {
                            if (!window.confirm('Poistetaanko tiketti?')) return;
                            await deleteTicket(ticket.id);
                            onClose();
                          }}
                        >
                          <LuTrash2 /> Poista
                        </Button>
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
