import { mergeTicket } from '@shared/flow';
import { adminDb } from '@/lib/server/admin';
import { route } from '@/lib/server/route';
import { dispatch } from '@/lib/server/runs';

/** Squash-merges the ticket's PR (the Merge button). */
export const POST = route<{ id: string }>({}, async ({ params }) => {
  await mergeTicket(adminDb(), params.id);
  // Tickets waiting for this one may have been queued.
  await dispatch();
  return { ok: true };
});
