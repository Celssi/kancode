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
import { extractJsonFromText } from '@/lib/server/structuredOutput';

export class ClaudeUnavailable extends Error {}

const JSON_ONLY = `Vastaa vain yhdellä JSON-objektilla. Ei markdownia, ei koodiaideita, ei selitystä ennen tai jälkeen.`;

const REFINE_JSON_SHAPE = `Muoto: {"title":"string","description":"string","priority":"low"|"normal"|"high"}. description on markdown-merkkijono JSONissa.`;

const SPLIT_JSON_SHAPE = `Muoto: {"tickets":[{"title":"string","description":"string","priority":"low"|"normal"|"high"}, ...]} (2–8 kpl). description on markdown-merkkijono JSONissa.`;

function textFromMessage(content: Anthropic.Messages.ContentBlock[]): string {
  return content
    .filter((b): b is Anthropic.Messages.TextBlock => b.type === 'text')
    .map(b => b.text)
    .join('');
}

async function parseStructured<T extends z.ZodType>(
  client: Anthropic,
  llm: ResolvedLlmConfig,
  opts: {
    system: string;
    userContent: string;
    schema: T;
    jsonShape: string;
    maxTokens: number;
  }
): Promise<z.infer<T>> {
  if (llm.provider === 'ollama') {
    const response = await client.messages.create({
      model: llm.model,
      max_tokens: opts.maxTokens,
      system: `${opts.system}\n\n${JSON_ONLY}\n${opts.jsonShape}`,
      messages: [{ role: 'user', content: opts.userContent }],
    });
    if (response.stop_reason === 'refusal') {
      throw new ClaudeUnavailable('refusal');
    }
    let parsed: z.infer<T>;
    try {
      parsed = opts.schema.parse(
        extractJsonFromText(textFromMessage(response.content))
      );
    } catch {
      throw new ClaudeUnavailable('Invalid structured output');
    }
    return parsed;
  }

  const response = await client.beta.messages.parse({
    model: llm.model,
    max_tokens: opts.maxTokens,
    betas: ['server-side-fallback-2026-07-01'],
    fallbacks: 'default',
    system: opts.system,
    output_config: { effort: 'low', format: betaZodOutputFormat(opts.schema) },
    messages: [{ role: 'user', content: opts.userContent }],
  });
  const parsed = response.parsed_output;
  if (response.stop_reason === 'refusal' || !parsed) {
    throw new ClaudeUnavailable('No structured output');
  }
  return parsed;
}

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
  const parsed = await parseStructured(client, llm, {
    system: SPLIT_SYSTEM,
    userContent: `Repositorio: ${input.repo}\n\nOtsikko: ${input.title}\n\nKuvaus:\n${input.description || '(tyhjä)'}`,
    schema: Split,
    jsonShape: SPLIT_JSON_SHAPE,
    maxTokens: 16000,
  });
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
  const parsed = await parseStructured(client, llm, {
    system: REFINE_SYSTEM,
    userContent: `Repositorio: ${input.repo}\n\nOtsikko: ${input.title}\n\nKuvaus:\n${input.description || '(tyhjä)'}`,
    schema: Refined,
    jsonShape: REFINE_JSON_SHAPE,
    maxTokens: 8000,
  });
  return {
    title: parsed.title.trim(),
    description: parsed.description.trim(),
    priority: parsed.priority,
  };
}
