'use client';

import { useState } from 'react';
import { Button, Field, NativeSelect, Stack } from '@chakra-ui/react';
import { AGENT_MODELS, type AppSettings } from '@shared/types';
import { DEFAULT_GEMINI_MODEL, onlineRunners } from '@shared/llm';
import { useLocalRunners } from '@/lib/firestore';
import { useNow } from '@/hooks/useNow';
import { api } from '@/lib/apiClient';
import { showError } from '@/lib/notify';
import { toaster } from '@/components/ui/toaster-instance';
import { AppDialog } from '@/components/ui/app-dialog';

/**
 * The local model choices: models installed on every online machine (a run
 * may land on any of them), plus the saved one. Pure.
 */
function localOptions(perMachine: string[][], saved: string): string[] {
  const [first = [], ...rest] = perMachine;
  const installed = first.filter(name =>
    rest.every(models => models.includes(name))
  );
  return saved && !installed.includes(saved)
    ? [saved, ...installed]
    : installed;
}

/**
 * Pilvimalli and lokaalimalli for the whole installation. The parent
 * remounts the dialog on every opening, so the form starts from the
 * current settings.
 */
export function ModelSettingsDialog({
  open,
  onClose,
  settings,
}: {
  open: boolean;
  onClose: () => void;
  settings: AppSettings;
}) {
  const now = useNow(60_000);
  const runners = onlineRunners(useLocalRunners(), now);
  const [cloudModel, setCloudModel] = useState(
    settings.cloudModel && !settings.cloudModel.startsWith('claude-')
      ? settings.cloudModel
      : DEFAULT_GEMINI_MODEL
  );
  const [localModel, setLocalModel] = useState(settings.localModel ?? '');
  const [saving, setSaving] = useState(false);
  const installed = localOptions(
    runners.map(runner => runner.models ?? []),
    localModel
  );
  const localDefault = runners[0]?.defaultModel ?? 'lokaalin OLLAMA_MODEL';

  const save = async () => {
    setSaving(true);
    try {
      await api('/api/settings', {
        cloudModel,
        localModel: localModel || null,
      });
      toaster.success({ title: 'Mallit tallennettu' });
      onClose();
    } catch (error) {
      showError('Tallennus epäonnistui', error);
    } finally {
      setSaving(false);
    }
  };

  return (
    <AppDialog
      open={open}
      onClose={onClose}
      title="Mallit"
      footer={
        <Button colorPalette="purple" onClick={save} loading={saving}>
          Tallenna
        </Button>
      }
    >
      <Stack gap={5}>
        <Field.Root>
          <Field.Label>Pilvimalli</Field.Label>
          <NativeSelect.Root>
            <NativeSelect.Field
              value={cloudModel}
              onChange={e => setCloudModel(e.target.value)}
            >
              {AGENT_MODELS.map(m => (
                <option key={m.id} value={m.id}>
                  {m.label}
                </option>
              ))}
            </NativeSelect.Field>
            <NativeSelect.Indicator />
          </NativeSelect.Root>
          <Field.HelperText>
            Gemini-malli, kun ajot menevät pilveen.
          </Field.HelperText>
        </Field.Root>
        <Field.Root>
          <Field.Label>Lokaalimalli</Field.Label>
          <NativeSelect.Root>
            <NativeSelect.Field
              value={localModel}
              onChange={e => setLocalModel(e.target.value)}
            >
              <option value="">Oletus ({localDefault})</option>
              {installed.map(name => (
                <option key={name} value={name}>
                  {name}
                </option>
              ))}
            </NativeSelect.Field>
            <NativeSelect.Indicator />
          </NativeSelect.Root>
          <Field.HelperText>
            Ollama-malli, kun ajot menevät lokaaliin. Listassa ovat mallit,
            jotka löytyvät jokaisen käynnissä olevan koneen Ollamasta.
          </Field.HelperText>
        </Field.Root>
      </Stack>
    </AppDialog>
  );
}
