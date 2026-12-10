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
  OLLAMA_MODEL_PRESETS,
  type LlmProvider,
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
import { ConfirmDialog } from '@/components/ui/confirm-dialog';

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
  llm: '' | LlmProvider;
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
        <Field.Label>LLM</Field.Label>
        <NativeSelect.Root>
          <NativeSelect.Field
            value={value.llm}
            onChange={e =>
              onChange({
                ...value,
                llm: e.target.value as AgentSettings['llm'],
              })
            }
          >
            <option value="">Oletus (ympäristö)</option>
            <option value="anthropic">Pilvi (Claude)</option>
            <option value="ollama">Paikallinen (Ollama)</option>
          </NativeSelect.Field>
          <NativeSelect.Indicator />
        </NativeSelect.Root>
        <Field.HelperText>
          Paikallinen vaatii Ollaman ja{' '}
          <code>KANCODE_RUNNER_EXECUTOR=local</code> kehitysympäristössä.
        </Field.HelperText>
      </Field.Root>
      <Field.Root>
        <Field.Label>Malli</Field.Label>
        {value.llm === 'ollama' ? (
          <>
            <NativeSelect.Root>
              <NativeSelect.Field
                value={
                  OLLAMA_MODEL_PRESETS.some(p => p.id === value.model)
                    ? value.model
                    : ''
                }
                onChange={e =>
                  onChange({
                    ...value,
                    model: e.target.value,
                  })
                }
              >
                <option value="">Kirjoita tai valitse alta</option>
                {OLLAMA_MODEL_PRESETS.map(m => (
                  <option key={m.id} value={m.id}>
                    {m.label}
                  </option>
                ))}
              </NativeSelect.Field>
              <NativeSelect.Indicator />
            </NativeSelect.Root>
            <Input
              mt={2}
              fontFamily="mono"
              fontSize="sm"
              placeholder="qwen4-35b-a3b-ud-iq2-m:latest"
              value={value.model}
              onChange={e => onChange({ ...value, model: e.target.value })}
            />
          </>
        ) : (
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
        )}
        <Field.HelperText>
          {value.llm === 'ollama'
            ? 'Ollama-mallin nimi täsmälleen kuten ollama list -s näyttää.'
            : 'Edullisempi malli riittää usein pieniin tiketteihin.'}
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
    llm: project?.agentLlmProvider ?? '',
    model: project?.agentModel ?? '',
    budget: project?.maxRunBudgetUsd ? String(project.maxRunBudgetUsd) : '',
    turns: project?.maxTurns ? String(project.maxTurns) : '',
    risk: project?.riskThreshold ?? DEFAULT_RISK_THRESHOLD,
  }));
  const [confirmRemove, setConfirmRemove] = useState(false);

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
      agentLlmProvider: agent.llm || null,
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
            onClick={() => setConfirmRemove(true)}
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
      <ConfirmDialog
        open={confirmRemove}
        title="Irrotetaanko projekti Kancodesta?"
        description="Kaikki sen tiketit, ajot ja liitteet poistetaan, ja keskeneräiset PR:t suljetaan."
        confirmLabel="Irrota"
        onConfirm={() => {
          setConfirmRemove(false);
          void api(`/api/projects/${project.id}`, undefined, 'DELETE').then(
            () => onClose(),
            error => showError('Irrotus epäonnistui', error)
          );
        }}
        onCancel={() => setConfirmRemove(false)}
      />
    </AppDialog>
  );
}
