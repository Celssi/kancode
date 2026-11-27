import { mergeTicket } from '@shared/flow';
import { adminDb } from '@/lib/server/admin';
import { route } from '@/lib/server/route';

/** Squash-merges the ticket's PR (the Merge button). */
export const POST = route<{ id: string }>({}, async ({ params }) => {
  await mergeTicket(adminDb(), params.id);
  return { ok: true };
});
