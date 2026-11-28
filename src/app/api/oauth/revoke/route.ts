import { adminDb } from '@/lib/server/admin';
import {
  clientAuthenticated,
  clientCredentials,
  CORS,
  oauthError,
  preflight,
} from '@/lib/server/oauth';
import { getClient, revokeToken } from '@/lib/server/oauthStore';
import { route } from '@/lib/server/route';

/** RFC 7009 token revocation: a client gives up one of its tokens. */
export const POST = route({ auth: false }, async ({ request }) => {
  const form = new URLSearchParams(await request.text());
  const { clientId, secret } = clientCredentials(
    form,
    request.headers.get('authorization')
  );
  const db = adminDb();
  const client = clientId ? await getClient(db, clientId) : null;
  if (!client || !clientAuthenticated(client, secret)) {
    return oauthError(401, 'invalid_client');
  }
  const token = form.get('token');
  if (token) await revokeToken(db, token, client.clientId);
  return new Response(null, { status: 200, headers: CORS });
});

export const OPTIONS = preflight;
