'use client';

import { useEffect, useMemo, useState } from 'react';
import { Box, NativeSelect } from '@chakra-ui/react';
import {
  AGENT_MODELS,
  DEFAULT_LLM_OPTIONS,
  OLLAMA_MODEL_PRESETS,
  type AppSettings,
  type LlmProvider,
} from '@shared/types';
import { DEFAULT_ANTHROPIC_MODEL } from '@shared/llm';
import { api } from '@/lib/apiClient';
import { showError } from '@/lib/notify';

const ENV_VALUE = 'env';

function optionKey(provider: LlmProvider, model: string) {
  return `${provider}:${model}`;
}

function labelFor(provider: LlmProvider, model: string): string {
  const preset = DEFAULT_LLM_OPTIONS.find(
    o => o.provider === provider && o.model === model
  );
  if (preset) return preset.label;
  const short =
    provider === 'ollama'
      ? (model.split(':')[0]?.slice(0, 24) ?? model)
      : model.replace(/^claude-/, '');
  return provider === 'ollama' ? `Ollama · ${short}` : `Claude · ${short}`;
}

type DeploymentHint = {
  llmProvider: LlmProvider;
  defaultModel: string;
};

export function DefaultModelSelect({ settings }: { settings: AppSettings }) {
  const [deployment, setDeployment] = useState<DeploymentHint | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    void api<DeploymentHint>('/api/deployment')
      .then(setDeployment)
      .catch(() => setDeployment(null));
  }, []);

  const envFallback = useMemo(() => {
    const provider = deployment?.llmProvider ?? 'anthropic';
    const model = deployment?.defaultModel?.trim() || DEFAULT_ANTHROPIC_MODEL;
    return { provider, model };
  }, [deployment]);

  const selectValue = useMemo(() => {
    if (settings.defaultAgentModel && settings.defaultAgentLlmProvider) {
      return optionKey(
        settings.defaultAgentLlmProvider,
        settings.defaultAgentModel
      );
    }
    return ENV_VALUE;
  }, [settings.defaultAgentModel, settings.defaultAgentLlmProvider]);

  const envLabel = labelFor(envFallback.provider, envFallback.model);

  const onChange = async (raw: string) => {
    setSaving(true);
    try {
      if (raw === ENV_VALUE) {
        await api('/api/settings', {
          defaultAgentModel: null,
          defaultAgentLlmProvider: null,
        });
        return;
      }
      const sep = raw.indexOf(':');
      if (sep <= 0) throw new Error('Virheellinen malli');
      const provider = raw.slice(0, sep) as LlmProvider;
      const model = raw.slice(sep + 1);
      if (!model || (provider !== 'anthropic' && provider !== 'ollama')) {
        throw new Error('Virheellinen malli');
      }
      await api('/api/settings', {
        defaultAgentModel: model,
        defaultAgentLlmProvider: provider,
      });
    } catch (error) {
      showError('Oletusmallin tallennus epäonnistui', error);
    } finally {
      setSaving(false);
    }
  };

  return (
    <Box display={{ base: 'none', md: 'block' }}>
      <NativeSelect.Root
        size="sm"
        w={{ md: '11rem', lg: '13rem' }}
        disabled={saving}
      >
        <NativeSelect.Field
          aria-label="Oletusmalli"
          title="Oletusmalli uusille ajoille (projektin tyhjä asetus)"
          value={selectValue}
          onChange={e => void onChange(e.target.value)}
        >
          <option value={ENV_VALUE}>Ympäristö · {envLabel}</option>
          <optgroup label="Pilvi (Claude)">
            {AGENT_MODELS.map(m => (
              <option key={m.id} value={optionKey('anthropic', m.id)}>
                {m.label}
              </option>
            ))}
          </optgroup>
          <optgroup label="Paikallinen (Ollama)">
            {OLLAMA_MODEL_PRESETS.map(m => (
              <option key={m.id} value={optionKey('ollama', m.id)}>
                {m.label}
              </option>
            ))}
          </optgroup>
        </NativeSelect.Field>
        <NativeSelect.Indicator />
      </NativeSelect.Root>
    </Box>
  );
}
