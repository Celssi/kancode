'use client';

import { useState } from 'react';
import { Button, HStack, Input, Stack, Textarea } from '@chakra-ui/react';
import { LuSparkles } from 'react-icons/lu';
import { keptReferenceRepos } from '@shared/referenceRepos';
import type { Priority, Project, Ticket } from '@shared/types';
import { DraftOptions } from '@/components/DraftOptions';
import { ReferenceReposField } from '@/components/ReferenceReposField';
import { updateTicket } from '@/lib/firestore';
import { api } from '@/lib/apiClient';
import { showError } from '@/lib/notify';

interface EditorDraft {
  title: string;
  description: string;
  priority: Priority;
}

export function Editor({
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
