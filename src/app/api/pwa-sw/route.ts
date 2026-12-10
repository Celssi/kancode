import { connection } from 'next/server';
import { serviceWorkerResponse } from '@/lib/server/pwaSw';
import { route } from '@/lib/server/route';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

// Public: the browser fetches this while registering the worker, before auth.
// connection() keeps K_REVISION a runtime read inside the Cloud Run image.
export const GET = route({ auth: false }, async () => {
  await connection();
  return serviceWorkerResponse();
});
