import Anthropic from '@anthropic-ai/sdk';
import { betaZodOutputFormat } from '@anthropic-ai/sdk/helpers/beta/zod';
import { z } from 'zod';
import {
  requiresAnthropicApiKey,
  resolveLlmConfig,
  type LlmDefaults,
  type LlmProject,
  type ResolvedLlmConfig,
} from '@shared/llm';
import { APP_SETTINGS_PATH, type AppSettings } from '@shared/types';
import { adminDb } from '@/lib/server/admin';

export class ClaudeUnavailable extends Error {}

function createAnthropic(config: ResolvedLlmConfig): Anthropic {
  if (requiresAnthropicApiKey(config) && !config.anthropicApiKey) {
    throw new ClaudeUnavailable('ANTHROPIC_API_KEY puuttuu');
  }
  const options: ConstructorParameters<typeof Anthropic>[0] = {
    apiKey: config.anthropicApiKey || 'ollama',
  };
  if (config.anthropicBaseUrl) {
    options.baseURL = config.anthropicBaseUrl;
  }
  if (config.anthropicAuthToken) {
    options.defaultHeaders = {
      'x-api-key': config.anthropicApiKey || 'ollama',
      Authorization: `Bearer ${config.anthropicAuthToken}`,
    };
  }
  return new Anthropic(options);
}

async function loadLlmDefaults(): Promise<LlmDefaults | null> {
  const snap = await adminDb().doc(APP_SETTINGS_PATH).get();
  if (!snap.exists) return null;
  const data = snap.data() as AppSettings;
  return {
    defaultAgentModel: data.defaultAgentModel ?? null,
    defaultAgentLlmProvider: data.defaultAgentLlmProvider ?? null,
  };
}

async function llmForTicket(
  project?: LlmProject | null,
  env: Record<string, string | undefined> = process.env
): Promise<ResolvedLlmConfig> {
  return resolveLlmConfig(project ?? null, env, await loadLlmDefaults());
}

const REFINE_SYSTEM = `Olet kokenut tuoteomistaja ja ohjelmistoarkkitehti. Muotoilet kanban-tiketin niin, että tekoälyagentti voi toteuttaa sen itsenäisesti alusta loppuun.
Säilytä käyttäjän tarkoitus. Älä keksi vaatimuksia, joita käyttäjä ei ole pyytänyt; jos jokin on epäselvää, kirjaa se avoimeksi kysymykseksi.
Kirjoita samalla kielellä kuin käyttäjä. Kuvaus on markdownia, jossa osiot: Tavoite, Toteutus (lyhyet ehdotukset), Hyväksymiskriteerit (tarkistettava lista) ja tarvittaessa Avoimet kysymykset.
Otsikko on lyhyt ja alkaa verbillä.`;

const Refined = z.object({
  title: z.string(),
  description: z.string(),
  priority: z.enum(['low', 'normal', 'high']),
});

const SPLIT_SYSTEM = `Olet kokenut tuoteomistaja ja ohjelmistoarkkitehti. Pilkot liian suuren kanban-tiketin 2–8 pienempään tikettiin, joista tekoälyagentti voi toteuttaa jokaisen omana pull requestinaan.
Jokainen osa on itsenäisesti toteutettava ja testattava, ja ne on järjestetty toteutusjärjestykseen: aiempi osa ei riipu myöhemmästä.
Säilytä käyttäjän tarkoitus. Älä keksi vaatimuksia, joita alkuperäisessä tiketissä ei ole. Älä toista koko alkuperäistä kuvausta jokaisessa osassa: kerro mitä tämä osa tekee.
Kirjoita samalla kielellä kuin käyttäjä. Kuvaus on markdownia, jossa osiot Tavoite ja Hyväksymiskriteerit (tarkistettava lista). Otsikko on lyhyt ja alkaa verbillä.`;

const Split = z.object({
  tickets: z.array(Refined).min(2).max(8),
});

/** Claude proposes smaller tickets that together do what one big one asks. */
export async function splitTicket(input: {
  title: string;
  description: string;
  repo: string;
  project?: LlmProject | null;
}): Promise<z.infer<typeof Refined>[]> {
  const llm = await llmForTicket(input.project);
  const client = createAnthropic(llm);
  const response = await client.beta.messages.parse({
    model: llm.model,
    max_tokens: 16000,
    betas: ['server-side-fallback-2026-07-01'],
    fallbacks: 'default',
    system: SPLIT_SYSTEM,
    output_config: { effort: 'low', format: betaZodOutputFormat(Split) },
    messages: [
      {
        role: 'user',
        content: `Repositorio: ${input.repo}\n\nOtsikko: ${input.title}\n\nKuvaus:\n${input.description || '(tyhjä)'}`,
      },
    ],
  });
  const parsed = response.parsed_output;
  if (response.stop_reason === 'refusal' || !parsed) {
    throw new ClaudeUnavailable('No split');
  }
  return parsed.tickets.map(t => ({
    title: t.title.trim(),
    description: t.description.trim(),
    priority: t.priority,
  }));
}

export async function refineTicket(input: {
  title: string;
  description: string;
  repo: string;
  project?: LlmProject | null;
}): Promise<z.infer<typeof Refined>> {
  const llm = await llmForTicket(input.project);
  const client = createAnthropic(llm);
  const response = await client.beta.messages.parse({
    model: llm.model,
    max_tokens: 8000,
    betas: ['server-side-fallback-2026-07-01'],
    fallbacks: 'default',
    system: REFINE_SYSTEM,
    output_config: { effort: 'low', format: betaZodOutputFormat(Refined) },
    messages: [
      {
        role: 'user',
        content: `Repositorio: ${input.repo}\n\nOtsikko: ${input.title}\n\nKuvaus:\n${input.description || '(tyhjä)'}`,
      },
    ],
  });
  const parsed = response.parsed_output;
  if (response.stop_reason === 'refusal' || !parsed) {
    throw new ClaudeUnavailable('No refinement');
  }
  return {
    title: parsed.title.trim(),
    description: parsed.description.trim(),
    priority: parsed.priority,
  };
}
