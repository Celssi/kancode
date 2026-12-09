import { z } from 'zod';
import { APP_SETTINGS_PATH } from '@shared/types';
import { adminDb } from '@/lib/server/admin';
import { route } from '@/lib/server/route';
import { dispatch } from '@/lib/server/runs';

const Body = z
  .object({
    monthlyBudgetUsd: z.number().positive().max(100000).nullable().optional(),
    defaultAgentModel: z.string().trim().min(1).max(200).nullable().optional(),
    defaultAgentLlmProvider: z
      .enum(['anthropic', 'ollama'])
      .nullable()
      .optional(),
  })
  .refine(
    body =>
      (body.defaultAgentModel == null &&
        body.defaultAgentLlmProvider == null) ||
      (body.defaultAgentModel != null && body.defaultAgentLlmProvider != null),
    {
      message:
        'Oletusmalli ja LLM-provider on annettava yhdessä tai tyhjennetty.',
    }
  );

/** Saves installation settings; waiting runs start when the budget changes. */
export const POST = route<Record<string, string>, z.infer<typeof Body>>(
  { body: Body },
  async ({ body }) => {
    const patch = Object.fromEntries(
      Object.entries(body).filter(([, value]) => value !== undefined)
    );
    await adminDb().doc(APP_SETTINGS_PATH).set(patch, { merge: true });
    if ('monthlyBudgetUsd' in patch) await dispatch();
    return { ok: true };
  }
);
