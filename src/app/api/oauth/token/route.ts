import { adminDb } from '@/lib/server/admin';
import {
  clientAuthenticated,
  clientCredentials,
  CORS,
  oauthError,
  preflight,
  tokenResponse,
  verifyPkce,
} from '@/lib/server/oauth';
import {
  consumeCode,
  consumeRefreshToken,
  getClient,
  issueTokens,
} from '@/lib/server/oauthStore';
import { route } from '@/lib/server/route';

/** The token endpoint: authorization_code (with PKCE) and refresh_token. */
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

  const grantType = form.get('grant_type');
  let resource: string;
  if (grantType === 'authorization_code') {
    const code = form.get('code') ?? '';
    const verifier = form.get('code_verifier') ?? '';
    const grant = code ? await consumeCode(db, code) : null;
    if (
      !grant ||
      grant.clientId !== client.clientId ||
      grant.redirectUri !== form.get('redirect_uri') ||
      !verifyPkce(verifier, grant.codeChallenge)
    ) {
      return oauthError(400, 'invalid_grant');
    }
    resource = grant.resource;
  } else if (grantType === 'refresh_token') {
    const previous = await consumeRefreshToken(
      db,
      form.get('refresh_token') ?? '',
      client.clientId
    );
    if (!previous) return oauthError(400, 'invalid_grant');
    resource = previous.resource;
  } else {
    return oauthError(400, 'unsupported_grant_type');
  }

  const { access, refresh } = await issueTokens(db, client.clientId, resource);
  return Response.json(tokenResponse(access, refresh), {
    headers: { ...CORS, 'Cache-Control': 'no-store', Pragma: 'no-cache' },
  });
});

export const OPTIONS = preflight;
