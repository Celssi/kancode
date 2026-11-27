'use client';

import {
  useEffect,
  useState,
  type ClipboardEvent,
  type DragEvent,
  type KeyboardEvent,
} from 'react';
import {
  Button,
  HStack,
  Input,
  SegmentGroup,
  Stack,
  Text,
  Textarea,
} from '@chakra-ui/react';
import { LuSparkles } from 'react-icons/lu';
import type { Priority, Project } from '@shared/types';
import { createTicket } from '@/lib/firestore';
import { api } from '@/lib/apiClient';
import { toaster } from '@/components/ui/toaster-instance';
import { AppDialog } from '@/components/ui/app-dialog';
import { imageFiles, uploadAttachment } from '@/lib/attachments';
import {
  AddImagesButton,
  PasteHint,
  PendingImages,
  type PendingImage,
} from '@/components/Attachments';
import { DraftOptions } from '@/components/DraftOptions';

type Target = 'backlog' | 'todo';

interface Draft {
  title: string;
  description: string;
  priority: Priority;
}

const EMPTY: Draft = { title: '', description: '', priority: 'normal' };

export function NewTicketDialog({
  project,
  status,
  onClose,
}: {
  project: Project;
  status: Target | null;
  onClose: () => void;
}) {
  const [draft, setDraft] = useState<Draft>(EMPTY);
  const [beforeRefine, setBeforeRefine] = useState<Draft | null>(null);
  const [target, setTarget] = useState<Target>('backlog');
  const [refining, setRefining] = useState(false);
  const [saving, setSaving] = useState(false);
  const [images, setImages] = useState<PendingImage[]>([]);

  const addImages = (files: File[]) =>
    setImages(list => [
      ...list,
      ...files.map(file => ({ id: crypto.randomUUID(), file })),
    ]);
  const removeImage = (id: string) =>
    setImages(list => list.filter(image => image.id !== id));

  const onPaste = (e: ClipboardEvent) => {
    const { files } = imageFiles(e.clipboardData?.files);
    if (files.length) {
      e.preventDefault();
      addImages(files);
    }
  };
  const onDrop = (e: DragEvent) => {
    const { files, rejected } = imageFiles(e.dataTransfer?.files);
    if (files.length || rejected) e.preventDefault();
    if (rejected) toaster.warning({ title: 'Vain kuvat, max 10 Mt' });
    if (files.length) addImages(files);
  };

  useEffect(() => {
    if (status) setTarget(status);
  }, [status]);

  const set = (patch: Partial<Draft>) => setDraft(d => ({ ...d, ...patch }));
  const canSave = draft.title.trim().length > 0 && !saving && !refining;

  const refine = async () => {
    if (!draft.title.trim()) return;
    setRefining(true);
    try {
      const result = await api<Draft>('/api/tickets/refine', {
        title: draft.title,
        description: draft.description,
        repo: project.repoFullName,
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
    if (!canSave) return;
    setSaving(true);
    try {
      const id = await createTicket({
        projectId: project.id,
        title: draft.title.trim(),
        description: draft.description.trim(),
        priority: draft.priority,
        status: 'backlog',
      });
      for (const image of images) {
        // Uploaded one by one so the ticket keeps the images in order.
        // react-doctor-disable-next-line react-doctor/async-await-in-loop
        await uploadAttachment(id, image.file);
      }
      if (target === 'todo') await api(`/api/tickets/${id}/start`, {});
      setImages([]);
      setDraft(EMPTY);
      setBeforeRefine(null);
      onClose();
      toaster.success({
        title:
          target === 'todo'
            ? 'Tiketti lisätty agentin jonoon'
            : 'Tiketti lisätty backlogiin',
      });
    } catch (error) {
      toaster.error({
        title: 'Tallennus epäonnistui',
        description: error instanceof Error ? error.message : undefined,
      });
    } finally {
      setSaving(false);
    }
  };

  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
      e.preventDefault();
      void save();
    }
  };

  return (
    <AppDialog
      open={status !== null}
      onClose={onClose}
      size="lg"
      title="Uusi tiketti"
      footer={
        <HStack w="full" justify="space-between" gap={3}>
          <Text
            fontSize="xs"
            color="fg.subtle"
            display={{ base: 'none', md: 'block' }}
          >
            ⌘/Ctrl + Enter tallentaa
          </Text>
          <Button
            colorPalette="purple"
            onClick={save}
            loading={saving}
            disabled={!canSave}
            ms="auto"
            w={{ base: 'full', md: 'auto' }}
          >
            {target === 'todo'
              ? 'Lisää ja käynnistä agentti'
              : 'Lisää backlogiin'}
          </Button>
        </HStack>
      }
    >
      <Stack
        gap={3}
        onKeyDown={onKeyDown}
        onPaste={onPaste}
        onDragOver={e => e.preventDefault()}
        onDrop={onDrop}
      >
        <Input
          autoFocus
          size="lg"
          fontWeight="medium"
          placeholder="Mitä pitää tehdä?"
          value={draft.title}
          onChange={e => set({ title: e.target.value })}
        />
        <Textarea
          placeholder="Kuvaus (markdown). Kerro tavoite, rajaukset ja miten tuloksen voi todentaa – tai kirjoita pari riviä ja anna Clauden hioa."
          value={draft.description}
          onChange={e => set({ description: e.target.value })}
          minH="160px"
          maxH={{ base: '40dvh', md: '360px' }}
          autoresize
          fontSize="sm"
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
          <HStack gap={2}>
            <AddImagesButton onFiles={addImages}>Kuva</AddImagesButton>
            <Button
              size="sm"
              variant="outline"
              onClick={refine}
              loading={refining}
              loadingText="Claude hioo…"
              disabled={!draft.title.trim()}
            >
              <LuSparkles /> Hio Claudella
            </Button>
          </HStack>
        </HStack>
        <PendingImages images={images} onRemove={removeImage} />
        {images.length === 0 ? <PasteHint /> : null}
        <Stack gap={1.5} pt={1}>
          <Text fontSize="xs" fontWeight="medium" color="fg.muted">
            Sarake
          </Text>
          <SegmentGroup.Root
            size="sm"
            value={target}
            onValueChange={e => setTarget(e.value as Target)}
          >
            <SegmentGroup.Indicator />
            <SegmentGroup.Items
              items={[
                { value: 'backlog', label: 'Backlog' },
                { value: 'todo', label: 'Todo – agentti aloittaa' },
              ]}
            />
          </SegmentGroup.Root>
        </Stack>
      </Stack>
    </AppDialog>
  );
}
