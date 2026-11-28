import { adminDb } from '@/lib/server/admin';
import {
  ClientRegistration,
  CORS,
  oauthError,
  preflight,
  validRedirectUri,
} from '@/lib/server/oauth';
import { registerClient } from '@/lib/server/oauthStore';
import { route } from '@/lib/server/route';

/**
 * RFC 7591 dynamic client registration. Anyone may register, but a client
 * gets nothing until the owner approves it on the consent page.
 */
export const POST = route({ auth: false }, async ({ request }) => {
  const parsed = ClientRegistration.safeParse(
    await request.json().catch(() => null)
  );
  if (!parsed.success) {
    return oauthError(400, 'invalid_client_metadata', 'Malformed request.');
  }
  const registration = parsed.data;
  if (!registration.redirect_uris.every(validRedirectUri)) {
    return oauthError(400, 'invalid_redirect_uri', 'Unsupported redirect URI.');
  }
  const { client, secret } = await registerClient(adminDb(), registration);
  return Response.json(
    {
      client_id: client.clientId,
      client_id_issued_at: Math.floor(client.createdAt / 1000),
      ...(secret ? { client_secret: secret, client_secret_expires_at: 0 } : {}),
      client_name: client.clientName,
      redirect_uris: client.redirectUris,
      token_endpoint_auth_method: client.authMethod,
      grant_types: ['authorization_code', 'refresh_token'],
      response_types: ['code'],
    },
    { status: 201, headers: { ...CORS, 'Cache-Control': 'no-store' } }
  );
});

export const OPTIONS = preflight;
