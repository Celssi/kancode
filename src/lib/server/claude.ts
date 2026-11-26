import Anthropic from '@anthropic-ai/sdk';
import { betaZodOutputFormat } from '@anthropic-ai/sdk/helpers/beta/zod';
import { z } from 'zod';

const MODEL = process.env.CLAUDE_MODEL || 'claude-opus-5-5';

export class ClaudeUnavailable extends Error {}

const REFINE_SYSTEM = `Olet kokenut tuoteomistaja ja ohjelmistoarkkitehti. Muotoilet kanban-tiketin niin, että tekoälyagentti voi toteuttaa sen itsenäisesti alusta loppuun.
Säilytä käyttäjän tarkoitus. Älä keksi vaatimuksia, joita käyttäjä ei ole pyytänyt; jos jokin on epäselvää, kirjaa se avoimeksi kysymykseksi.
Kirjoita samalla kielellä kuin käyttäjä. Kuvaus on markdownia, jossa osiot: Tavoite, Toteutus (lyhyet ehdotukset), Hyväksymiskriteerit (tarkistettava lista) ja tarvittaessa Avoimet kysymykset.
Otsikko on lyhyt ja alkaa verbillä.`;

const Refined = z.object({
  title: z.string(),
  description: z.string(),
  priority: z.enum(['low', 'normal', 'high']),
});

export async function refineTicket(input: {
  title: string;
  description: string;
  repo: string;
}): Promise<z.infer<typeof Refined>> {
  const response = await new Anthropic().beta.messages.parse({
    model: MODEL,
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
