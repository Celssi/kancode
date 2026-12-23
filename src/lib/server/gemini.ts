import { GoogleGenAI, ThinkingLevel } from '@google/genai';
import { z } from 'zod';
import { resolveLlmConfig, type LlmSettings } from '@shared/llm';
import { APP_SETTINGS_PATH, type AppSettings } from '@shared/types';
import { adminDb } from '@/lib/server/admin';
import { extractJsonFromText } from '@/lib/server/structuredOutput';
import { withGeminiRetry } from '@/lib/server/geminiRetry';

export class GeminiUnavailable extends Error {}

const JSON_ONLY = `Vastaa vain yhdellä JSON-objektilla. Ei markdownia, ei koodiaitoja, ei selitystä ennen tai jälkeen.`;

const REFINE_JSON_SHAPE = `Muoto: {"title":"string","description":"string","priority":"low"|"normal"|"high"}. description on markdown-merkkijono JSONissa.`;

const SPLIT_JSON_SHAPE = `Muoto: {"tickets":[{"title":"string","description":"string","priority":"low"|"normal"|"high"}, ...]} (2–8 kpl). description on markdown-merkkijono JSONissa.`;

async function loadLlmSettings(): Promise<LlmSettings | null> {
  const snap = await adminDb().doc(APP_SETTINGS_PATH).get();
  if (!snap.exists) return null;
  const data = snap.data() as AppSettings;
  return { cloudModel: data.cloudModel, localModel: data.localModel };
}

async function llmForTicket() {
  return resolveLlmConfig(process.env, await loadLlmSettings());
}

async function parseStructured<T extends z.ZodType>(opts: {
  system: string;
  userContent: string;
  schema: T;
  jsonShape: string;
  maxTokens: number;
}): Promise<z.infer<T>> {
  const llm = await llmForTicket();
  if (llm.provider === 'ollama') {
    const base = llm.ollamaBaseUrl ?? 'http://127.0.0.1:11434';
    const response = await fetch(`${base.replace(/\/+$/, '')}/api/chat`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        model: llm.model,
        stream: false,
        messages: [
          {
            role: 'system',
            content: `${opts.system}\n\n${JSON_ONLY}\n${opts.jsonShape}`,
          },
          { role: 'user', content: opts.userContent },
        ],
      }),
    });
    if (!response.ok) throw new GeminiUnavailable('Ollama ei vastaa');
    const payload = (await response.json()) as {
      message?: { content?: string };
    };
    try {
      return opts.schema.parse(
        extractJsonFromText(payload.message?.content ?? '')
      );
    } catch {
      throw new GeminiUnavailable('Invalid structured output');
    }
  }

  const client = new GoogleGenAI({
    enterprise: true,
    project: llm.geminiProject,
    location: llm.geminiLocation,
  });
  const response = await withGeminiRetry(() =>
    client.models.generateContent({
      model: llm.ticketModel,
      contents: opts.userContent,
      config: {
        systemInstruction: opts.system,
        responseMimeType: 'application/json',
        responseJsonSchema: z.toJSONSchema(opts.schema),
        maxOutputTokens: opts.maxTokens,
        thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
      },
    })
  );
  const text = response.text?.trim();
  if (!text) throw new GeminiUnavailable('No structured output');
  try {
    return opts.schema.parse(JSON.parse(text));
  } catch {
    throw new GeminiUnavailable('Invalid structured output');
  }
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

/** Gemini proposes smaller tickets that together do what one big one asks. */
export async function splitTicket(input: {
  title: string;
  description: string;
  repo: string;
}): Promise<z.infer<typeof Refined>[]> {
  const parsed = await parseStructured({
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
}): Promise<z.infer<typeof Refined>> {
  const parsed = await parseStructured({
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
