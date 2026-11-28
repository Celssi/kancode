import { adminDb } from '@/lib/server/admin';
import { deleteProjectCompletely } from '@/lib/server/cleanup';
import { dispatch } from '@/lib/server/runs';
import { route } from '@/lib/server/route';

/** Disconnects a project and deletes its tickets completely. */
export const DELETE = route<{ id: string }>({}, async ({ params }) => {
  await deleteProjectCompletely(adminDb(), params.id);
  await dispatch();
  return { ok: true };
});
