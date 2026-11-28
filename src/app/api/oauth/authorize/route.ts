import { z } from 'zod';
import { HttpError } from '@shared/errors';
import { adminDb } from '@/lib/server/admin';
import {
  AuthorizeRequest,
  mcpResource,
  OAUTH_SCOPE,
  redirectWith,
} from '@/lib/server/oauth';
import {
  createCode,
  getClient,
  markApproved,
  publicOrigin,
} from '@/lib/server/oauthStore';
import { route } from '@/lib/server/route';

const Decision = z.object({
  request: AuthorizeRequest,
  approve: z.boolean(),
});

/**
 * Checks the request against the registered client. A bad client or
 * redirect URI is shown on the page and never redirected to (RFC 6749
 * §4.1.2.1); everything after that goes back to the client.
 */
async function checkedClient(request: AuthorizeRequest) {
  const client = await getClient(adminDb(), request.client_id);
  if (!client) throw new HttpError(400, 'Tuntematon sovellus.');
  if (!client.redirectUris.includes(request.redirect_uri)) {
    throw new HttpError(400, 'Paluuosoite ei kuulu sovellukselle.');
  }
  return client;
}

/** What the consent page shows: the client's name and where it returns. */
export const GET = route({}, async ({ request }) => {
  const query = Object.fromEntries(new URL(request.url).searchParams);
  const parsed = AuthorizeRequest.safeParse(query);
  if (!parsed.success) throw new HttpError(400, 'Virheellinen pyyntö.');
  const client = await checkedClient(parsed.data);
  return {
    clientName: client.clientName,
    redirectHost:
      new URL(parsed.data.redirect_uri).host || parsed.data.redirect_uri,
  };
});

/** The owner's answer: a code for the client, or access_denied. */
export const POST = route<Record<string, string>, z.infer<typeof Decision>>(
  { body: Decision },
  async ({ request, body }) => {
    const { request: auth, approve } = body;
    const client = await checkedClient(auth);
    const origin = publicOrigin(request);
    const resource = mcpResource(origin);
    const base = { state: auth.state, iss: origin };
    if (!approve) {
      return {
        redirect: redirectWith(auth.redirect_uri, {
          ...base,
          error: 'access_denied',
        }),
      };
    }
    if (auth.resource && auth.resource.replace(/\/+$/, '') !== resource) {
      return {
        redirect: redirectWith(auth.redirect_uri, {
          ...base,
          error: 'invalid_target',
        }),
      };
    }
    const scopes = (auth.scope ?? OAUTH_SCOPE).split(/\s+/).filter(Boolean);
    if (scopes.some(scope => scope !== OAUTH_SCOPE)) {
      return {
        redirect: redirectWith(auth.redirect_uri, {
          ...base,
          error: 'invalid_scope',
        }),
      };
    }
    const db = adminDb();
    const code = await createCode(db, {
      clientId: client.clientId,
      redirectUri: auth.redirect_uri,
      codeChallenge: auth.code_challenge,
      resource,
    });
    await markApproved(db, client.clientId);
    return { redirect: redirectWith(auth.redirect_uri, { ...base, code }) };
  }
);
