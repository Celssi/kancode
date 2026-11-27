'use client';

import { useState } from 'react';
import {
  Button,
  Field,
  HStack,
  Input,
  NativeSelect,
  Stack,
  Textarea,
} from '@chakra-ui/react';
import type { MergePolicy, Project } from '@shared/types';
import { deleteProject, updateProject } from '@/lib/firestore';
import { toaster } from '@/components/ui/toaster-instance';
import { AppDialog } from '@/components/ui/app-dialog';

const lines = (text: string) =>
  text
    .split('\n')
    .map(line => line.trim())
    .filter(Boolean);

export function ProjectSettingsDialog({
  project,
  open,
  onClose,
}: {
  project: Project | null;
  open: boolean;
  onClose: () => void;
}) {
  // The parent remounts this dialog (new key) every time it opens, so the
  // form starts from the project's current settings.
  const [name, setName] = useState(project?.name ?? '');
  const [setup, setSetup] = useState(
    () => project?.setupCommands.join('\n') ?? ''
  );
  const [tests, setTests] = useState(
    () => project?.testCommands.join('\n') ?? ''
  );
  const [notes, setNotes] = useState(project?.agentNotes ?? '');
  const [mergePolicy, setMergePolicy] = useState<MergePolicy>(
    project?.mergePolicy ?? 'auto'
  );

  if (!project) return null;

  const save = async () => {
    await updateProject(project.id, {
      name: name.trim() || project.name,
      setupCommands: lines(setup),
      testCommands: lines(tests),
      agentNotes: notes,
      mergePolicy,
    });
    toaster.success({ title: 'Asetukset tallennettu' });
    onClose();
  };

  return (
    <AppDialog
      open={open}
      onClose={onClose}
      size="md"
      title={project.repoFullName}
      footer={
        <HStack w="full" justify="space-between">
          <Button
            variant="ghost"
            colorPalette="red"
            size="sm"
            onClick={async () => {
              if (
                !window.confirm(
                  'Irrotetaanko projekti Kancodesta? Tiketit jäävät tietokantaan.'
                )
              )
                return;
              await deleteProject(project.id);
              onClose();
            }}
          >
            Irrota
          </Button>
          <Button colorPalette="purple" onClick={save}>
            Tallenna
          </Button>
        </HStack>
      }
    >
      <Stack gap={4}>
        <Field.Root>
          <Field.Label>Nimi</Field.Label>
          <Input value={name} onChange={e => setName(e.target.value)} />
        </Field.Root>
        <Field.Root>
          <Field.Label>Asennuskomennot</Field.Label>
          <Textarea
            value={setup}
            onChange={e => setSetup(e.target.value)}
            fontFamily="mono"
            fontSize="sm"
            placeholder="npm ci"
          />
          <Field.HelperText>
            Yksi per rivi. Ajetaan kloonauksen jälkeen.
          </Field.HelperText>
        </Field.Root>
        <Field.Root>
          <Field.Label>Testikomennot</Field.Label>
          <Textarea
            value={tests}
            onChange={e => setTests(e.target.value)}
            fontFamily="mono"
            fontSize="sm"
            placeholder={'npm run lint\nnpm test'}
          />
          <Field.HelperText>
            Näiden on mentävä läpi ennen PR:ää. Tyhjä = agentti päättää itse.
          </Field.HelperText>
        </Field.Root>
        <Field.Root>
          <Field.Label>Ohjeet agentille</Field.Label>
          <Textarea
            value={notes}
            onChange={e => setNotes(e.target.value)}
            minH="100px"
            placeholder="Esim. käytä suomenkielisiä käyttöliittymätekstejä."
          />
          <Field.HelperText>Repon oma CLAUDE.md luetaan aina.</Field.HelperText>
        </Field.Root>
        <Field.Root>
          <Field.Label>Merge</Field.Label>
          <NativeSelect.Root>
            <NativeSelect.Field
              value={mergePolicy}
              onChange={e => setMergePolicy(e.target.value as MergePolicy)}
            >
              <option value="auto">Automaattinen, kun CI on vihreä</option>
              <option value="manual">Käsin</option>
            </NativeSelect.Field>
            <NativeSelect.Indicator />
          </NativeSelect.Root>
        </Field.Root>
      </Stack>
    </AppDialog>
  );
}
