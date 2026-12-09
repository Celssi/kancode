'use client';

import {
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
import { keptReferenceRepos } from '@shared/referenceRepos';
import type { Priority, Project } from '@shared/types';
import { createTicket } from '@/lib/firestore';
import { api } from '@/lib/apiClient';
import { toaster } from '@/components/ui/toaster-instance';
import { showError } from '@/lib/notify';
import { AppDialog } from '@/components/ui/app-dialog';
import {
  attachableFiles,
  uploadAttachmentsSequential,
} from '@/lib/attachments';
import {
  AddFilesButton,
  PasteHint,
  PendingImages,
  usePendingImages,
} from '@/components/Attachments';
import { DraftOptions } from '@/components/DraftOptions';
import { ReferenceReposField } from '@/components/ReferenceReposField';

type Target = 'backlog' | 'todo';

interface Draft {
  title: string;
  description: string;
  priority: Priority;
}

const EMPTY: Draft = { title: '', description: '', priority: 'normal' };

export function NewTicketDialog({
  project,
  projects,
  status,
  onClose,
}: {
  project: Project;
  projects: Project[];
  status: Target | null;
  onClose: () => void;
}) {
  const [draft, setDraft] = useState<Draft>(EMPTY);
  const [referenceRepos, setReferenceRepos] = useState<string[]>([]);
  const [beforeRefine, setBeforeRefine] = useState<Draft | null>(null);
  // The column the dialog was opened from, until the user picks another.
  const [chosenTarget, setTarget] = useState<Target | null>(null);
  const target = chosenTarget ?? status ?? 'backlog';
  const [refining, setRefining] = useState(false);
  const [saving, setSaving] = useState(false);
  const { images, add: addImages, remove: removeImage } = usePendingImages();

  const onPaste = (e: ClipboardEvent) => {
    const { files } = attachableFiles(e.clipboardData?.files);
    if (files.length) {
      e.preventDefault();
      addImages(files);
    }
  };
  const onDrop = (e: DragEvent) => {
    const { files, rejected } = attachableFiles(e.dataTransfer?.files);
    if (files.length || rejected) e.preventDefault();
    if (rejected) {
      toaster.warning({ title: 'Tiedostoa ei tueta tai se on yli 10 Mt' });
    }
    if (files.length) addImages(files);
  };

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
        projectId: project.id,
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
    if (!canSave) return;
    setSaving(true);
    try {
      const repos = keptReferenceRepos(referenceRepos, projects, project.id);
      const id = await createTicket({
        projectId: project.id,
        title: draft.title.trim(),
        description: draft.description.trim(),
        priority: draft.priority,
        status: 'backlog',
        ...(repos.length ? { referenceRepos: repos } : {}),
      });
      const attachmentFailures = await uploadAttachmentsSequential(
        id,
        images.map(image => image.file)
      );
      if (target === 'todo') await api(`/api/tickets/${id}/start`, {});
      // The parent opens the next dialog with a new key, which starts empty.
      onClose();
      const savedTitle =
        target === 'todo'
          ? 'Tiketti lisätty agentin jonoon'
          : 'Tiketti lisätty backlogiin';
      if (attachmentFailures > 0) {
        toaster.warning({
          title: savedTitle,
          description: `${attachmentFailures} liitettä ei tallentunut. Tiketti on silti luotu.`,
        });
      } else {
        toaster.success({ title: savedTitle });
      }
    } catch (error) {
      showError('Tallennus epäonnistui', error);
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
          placeholder="Kuvaus (markdown). Kerro tavoite, rajaukset ja miten tuloksen voi todentaa – tai kirjoita pari riviä ja anna AI:n hioa."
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
            <AddFilesButton onFiles={addImages}>Liite</AddFilesButton>
            <Button
              size="sm"
              variant="outline"
              onClick={refine}
              loading={refining}
              loadingText="AI hioo…"
              disabled={!draft.title.trim()}
            >
              <LuSparkles /> Hio AI:lla
            </Button>
          </HStack>
        </HStack>
        <PendingImages images={images} onRemove={removeImage} />
        {images.length === 0 ? <PasteHint /> : null}
        <ReferenceReposField
          projects={projects}
          currentProjectId={project.id}
          value={referenceRepos}
          onChange={setReferenceRepos}
        />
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
