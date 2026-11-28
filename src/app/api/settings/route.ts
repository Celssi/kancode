import { z } from 'zod';
import { APP_SETTINGS_PATH } from '@shared/types';
import { adminDb } from '@/lib/server/admin';
import { route } from '@/lib/server/route';
import { dispatch } from '@/lib/server/runs';

const Body = z.object({
  monthlyBudgetUsd: z.number().positive().max(100000).nullable(),
});

/** Saves the monthly budget; waiting runs start if it now allows them. */
export const POST = route<Record<string, string>, z.infer<typeof Body>>(
  { body: Body },
  async ({ body }) => {
    await adminDb()
      .doc(APP_SETTINGS_PATH)
      .set({ monthlyBudgetUsd: body.monthlyBudgetUsd }, { merge: true });
    await dispatch();
    return { ok: true };
  }
);
