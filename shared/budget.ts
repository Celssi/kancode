import type { Firestore } from 'firebase-admin/firestore';
import { billableRunCostUsd } from './runCost.ts';
import { startOfMonth } from './time.ts';
import type { Run } from './types.ts';
import { APP_SETTINGS_PATH, type AppSettings } from './types.ts';

/** Whether this month's spending has reached the monthly budget. Pure. */
export function budgetExceeded(
  spentUsd: number,
  monthlyBudgetUsd: number | null | undefined
): boolean {
  return (
    typeof monthlyBudgetUsd === 'number' &&
    monthlyBudgetUsd > 0 &&
    spentUsd >= monthlyBudgetUsd
  );
}

/** What runs started this month (Finnish time) have cost so far. */
export async function monthSpend(db: Firestore, now: number): Promise<number> {
  const runs = await db
    .collection('runs')
    .where('startedAt', '>=', startOfMonth(now))
    .select('costUsd', 'runnerExecutor')
    .get();
  return runs.docs.reduce((sum, doc) => {
    const data = doc.data() as Pick<Run, 'costUsd' | 'runnerExecutor'>;
    return sum + billableRunCostUsd(data);
  }, 0);
}

/**
 * Whether new runs may start under the monthly budget. Records the answer
 * in `settings/app` so the board can tell the user why runs wait.
 */
export async function budgetAllowsRuns(
  db: Firestore,
  now: number
): Promise<boolean> {
  const ref = db.doc(APP_SETTINGS_PATH);
  const settings = (await ref.get()).data() as AppSettings | undefined;
  const limit = settings?.monthlyBudgetUsd ?? null;
  const reached =
    limit !== null && budgetExceeded(await monthSpend(db, now), limit);
  if (Boolean(settings?.budgetReached) !== reached) {
    await ref.set({ budgetReached: reached }, { merge: true });
  }
  return !reached;
}
