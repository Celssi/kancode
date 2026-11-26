'use client';

import { useState } from 'react';
import {
  Button,
  CloseButton,
  Dialog,
  HStack,
  Input,
  NativeSelect,
  Portal,
  Stack,
  Textarea,
} from '@chakra-ui/react';
import { LuSparkles } from 'react-icons/lu';
import type { Priority, Project } from '@shared/types';
import { createTicket } from '@/lib/firestore';
import { api } from '@/lib/apiClient';
import { toaster } from '@/components/ui/toaster-instance';

export function NewTicketDialog({
  project,
  status,
  onClose,
}: {
  project: Project;
  status: 'backlog' | 'todo' | null;
  onClose: () => void;
}) {
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [priority, setPriority] = useState<Priority>('normal');
  const [refining, setRefining] = useState(false);
  const [saving, setSaving] = useState(false);

  const reset = () => {
    setTitle('');
    setDescription('');
    setPriority('normal');
  };

  const refine = async () => {
    if (!title.trim()) return;
    setRefining(true);
    try {
      const result = await api<{ title: string; description: string; priority: Priority }>(
        '/api/tickets/refine',
        { title, description, repo: project.repoFullName }
      );
      setTitle(result.title);
      setDescription(result.description);
      setPriority(result.priority);
    } catch (error) {
      toaster.error({ title: 'Hionta epäonnistui', description: String(error) });
    } finally {
      setRefining(false);
    }
  };

  const save = async (start: boolean) => {
    if (!title.trim() || !status) return;
    setSaving(true);
    try {
      const id = await createTicket({
        projectId: project.id,
        title: title.trim(),
        description: description.trim(),
        priority,
        status,
      });
      if (start) await api(`/api/tickets/${id}/start`, {});
      reset();
      onClose();
      toaster.success({ title: start ? 'Agentti käynnistetty' : 'Tiketti luotu' });
    } catch (error) {
      toaster.error({ title: 'Tallennus epäonnistui', description: String(error) });
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog.Root
      open={status !== null}
      onOpenChange={e => !e.open && onClose()}
      size={{ base: 'full', md: 'lg' }}
      placement="center"
    >
      <Portal>
        <Dialog.Backdrop />
        <Dialog.Positioner>
          <Dialog.Content>
            <Dialog.Header>
              <Dialog.Title>Uusi tiketti</Dialog.Title>
            </Dialog.Header>
            <Dialog.Body>
              <Stack gap={3}>
                <Input
                  autoFocus
                  placeholder="Mitä pitää tehdä?"
                  value={title}
                  onChange={e => setTitle(e.target.value)}
                />
                <Textarea
                  placeholder="Kuvaus (markdown). Kerro tavoite, rajaukset ja miten tuloksen voi todentaa."
                  value={description}
                  onChange={e => setDescription(e.target.value)}
                  minH="200px"
                  autoresize
                />
                <HStack justify="space-between" flexWrap="wrap" gap={2}>
                  <NativeSelect.Root size="sm" width="40">
                    <NativeSelect.Field
                      value={priority}
                      onChange={e => setPriority(e.target.value as Priority)}
                    >
                      <option value="high">Kiireellinen</option>
                      <option value="normal">Normaali</option>
                      <option value="low">Matala</option>
                    </NativeSelect.Field>
                    <NativeSelect.Indicator />
                  </NativeSelect.Root>
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={refine}
                    loading={refining}
                    disabled={!title.trim()}
                  >
                    <LuSparkles /> Hio Claudella
                  </Button>
                </HStack>
              </Stack>
            </Dialog.Body>
            <Dialog.Footer pb="max(1rem, env(safe-area-inset-bottom))">
              <Button variant="ghost" onClick={() => save(false)} loading={saving} disabled={!title.trim()}>
                Tallenna
              </Button>
              <Button colorPalette="purple" onClick={() => save(true)} loading={saving} disabled={!title.trim()}>
                Tallenna ja käynnistä
              </Button>
            </Dialog.Footer>
            <Dialog.CloseTrigger asChild>
              <CloseButton size="sm" />
            </Dialog.CloseTrigger>
          </Dialog.Content>
        </Dialog.Positioner>
      </Portal>
    </Dialog.Root>
  );
}
