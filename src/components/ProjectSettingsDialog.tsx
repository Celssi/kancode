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
import {
  AGENT_MODELS,
  DEFAULT_RISK_THRESHOLD,
  type MergePolicy,
  type Project,
  type RiskThreshold,
} from '@shared/types';
import { RISK_THRESHOLD_OPTIONS } from '@/lib/board';
import { McpServersEditor } from '@/components/McpServersEditor';
import { updateProject } from '@/lib/firestore';
import { api } from '@/lib/apiClient';
import { showError } from '@/lib/notify';
import { toaster } from '@/components/ui/toaster-instance';
import { AppDialog } from '@/components/ui/app-dialog';

const lines = (text: string) =>
  text
    .split('\n')
    .map(line => line.trim())
    .filter(Boolean);

/** A positive number from a form field, or null (= the default). */
function limit(text: string): number | null {
  const n = Number(text.replace(',', '.'));
  return text.trim() !== '' && Number.isFinite(n) && n > 0 ? n : null;
}

interface AgentSettings {
  model: string;
  budget: string;
  turns: string;
  risk: RiskThreshold;
}

function AgentFields({
  value,
  onChange,
}: {
  value: AgentSettings;
  onChange: (value: AgentSettings) => void;
}) {
  return (
    <Stack gap={4}>
      <Field.Root>
        <Field.Label>Riskiarvio</Field.Label>
        <NativeSelect.Root>
          <NativeSelect.Field
            value={value.risk}
            onChange={e =>
              onChange({ ...value, risk: e.target.value as RiskThreshold })
            }
          >
            {RISK_THRESHOLD_OPTIONS.map(option => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </NativeSelect.Field>
          <NativeSelect.Indicator />
        </NativeSelect.Root>
        <Field.HelperText>
          Agentti arvioi riskin ennen koodaamista. Rajan ylittyessä se odottaa
          lupaasi.
        </Field.HelperText>
      </Field.Root>
      <Field.Root>
        <Field.Label>Malli</Field.Label>
        <NativeSelect.Root>
          <NativeSelect.Field
            value={value.model}
            onChange={e => onChange({ ...value, model: e.target.value })}
          >
            <option value="">Oletus</option>
            {AGENT_MODELS.map(m => (
              <option key={m.id} value={m.id}>
                {m.label}
              </option>
            ))}
          </NativeSelect.Field>
          <NativeSelect.Indicator />
        </NativeSelect.Root>
        <Field.HelperText>
          Edullisempi malli riittää usein pieniin tiketteihin.
        </Field.HelperText>
      </Field.Root>
      <HStack gap={3} align="start">
        <Field.Root>
          <Field.Label>Budjetti / ajo ($)</Field.Label>
          <Input
            inputMode="decimal"
            placeholder="20"
            value={value.budget}
            onChange={e => onChange({ ...value, budget: e.target.value })}
          />
          <Field.HelperText>Katselmointi mukaan lukien.</Field.HelperText>
        </Field.Root>
        <Field.Root>
          <Field.Label>Kierrosraja</Field.Label>
          <Input
            inputMode="numeric"
            placeholder="250"
            value={value.turns}
            onChange={e => onChange({ ...value, turns: e.target.value })}
          />
          <Field.HelperText>Tyhjä = oletus.</Field.HelperText>
        </Field.Root>
      </HStack>
    </Stack>
  );
}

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
  const [agent, setAgent] = useState<AgentSettings>(() => ({
    model: project?.agentModel ?? '',
    budget: project?.maxRunBudgetUsd ? String(project.maxRunBudgetUsd) : '',
    turns: project?.maxTurns ? String(project.maxTurns) : '',
    risk: project?.riskThreshold ?? DEFAULT_RISK_THRESHOLD,
  }));

  if (!project) return null;

  const save = async () => {
    const turns = limit(agent.turns);
    await updateProject(project.id, {
      name: name.trim() || project.name,
      setupCommands: lines(setup),
      testCommands: lines(tests),
      agentNotes: notes,
      mergePolicy,
      agentModel: agent.model || null,
      maxRunBudgetUsd: limit(agent.budget),
      maxTurns: turns === null ? null : Math.round(turns),
      riskThreshold: agent.risk,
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
                  'Irrotetaanko projekti Kancodesta? Kaikki sen tiketit, ajot ja liitteet poistetaan, ja keskeneräiset PR:t suljetaan.'
                )
              )
                return;
              try {
                await api(`/api/projects/${project.id}`, undefined, 'DELETE');
                onClose();
              } catch (error) {
                showError('Irrotus epäonnistui', error);
              }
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
        <AgentFields value={agent} onChange={setAgent} />
        <McpServersEditor
          projectId={project.id}
          names={project.mcpServerNames ?? []}
        />
      </Stack>
    </AppDialog>
  );
}
