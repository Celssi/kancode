import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { z } from 'zod';

/*
 * OAuth 2.1 for Kancode's MCP server (the MCP authorization spec): metadata
 * documents, dynamic client registration, authorization code with PKCE,
 * and refresh tokens. Only the allow-listed owner can approve a client.
 * Everything here is pure; the store is in oauthStore.ts.
 */

export const OAUTH_SCOPE = 'kancode';
export const ACCESS_TOKEN_TTL_MS = 60 * 60 * 1000;
export const REFRESH_TOKEN_TTL_MS = 30 * 24 * 60 * 60 * 1000;
export const CODE_TTL_MS = 5 * 60 * 1000;

/** Token prefixes: access, refresh, authorization code, client secret. */
export const PREFIX = {
  access: 'kca_',
  refresh: 'kcr_',
  code: 'kcc_',
  secret: 'kcs_',
} as const;

export function generateSecret(prefix: string): string {
  return prefix + randomBytes(32).toString('base64url');
}

export function sha256(value: string): string {
  return createHash('sha256').update(value).digest('hex');
}

/** The MCP endpoint, which access tokens are issued for. */
export function mcpResource(origin: string): string {
  return `${origin}/api/mcp`;
}

/** RFC 9728 protected resource metadata for the MCP endpoint. */
export function protectedResourceMetadata(origin: string) {
  return {
    resource: mcpResource(origin),
    authorization_servers: [origin],
    scopes_supported: [OAUTH_SCOPE],
    bearer_methods_supported: ['header'],
    resource_name: 'Kancode',
  };
}

/** RFC 8414 authorization server metadata. */
export function authorizationServerMetadata(origin: string) {
  return {
    issuer: origin,
    authorization_endpoint: `${origin}/oauth/authorize`,
    token_endpoint: `${origin}/api/oauth/token`,
    registration_endpoint: `${origin}/api/oauth/register`,
    revocation_endpoint: `${origin}/api/oauth/revoke`,
    scopes_supported: [OAUTH_SCOPE],
    response_types_supported: ['code'],
    grant_types_supported: ['authorization_code', 'refresh_token'],
    code_challenge_methods_supported: ['S256'],
    token_endpoint_auth_methods_supported: [
      'none',
      'client_secret_post',
      'client_secret_basic',
    ],
    revocation_endpoint_auth_methods_supported: [
      'none',
      'client_secret_post',
      'client_secret_basic',
    ],
  };
}

/** The `WWW-Authenticate` header of a 401 from the MCP endpoint. */
export function mcpChallenge(origin: string): string {
  return `Bearer resource_metadata="${origin}/.well-known/oauth-protected-resource/api/mcp", scope="${OAUTH_SCOPE}"`;
}

/**
 * A redirect URI a client may register: https anywhere, http only to the
 * local machine (native clients such as Claude Code), or a private-use
 * scheme like `cursor://`. No fragments. Pure.
 */
export function validRedirectUri(uri: string): boolean {
  let url: URL;
  try {
    url = new URL(uri);
  } catch {
    // Not a URL at all.
    return false;
  }
  if (url.hash) return false;
  if (url.protocol === 'https:') return true;
  if (url.protocol === 'http:') {
    return ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
  }
  // Private-use schemes (RFC 8252) contain a dot or are app names; never
  // allow schemes that run code in the browser.
  return !['javascript:', 'data:', 'file:', 'vbscript:', 'blob:'].includes(
    url.protocol
  );
}

/** RFC 7591 registration request (the fields Kancode uses). */
export const ClientRegistration = z.object({
  redirect_uris: z.array(z.string().max(2000)).min(1).max(10),
  client_name: z.string().max(200).optional(),
  client_uri: z.string().max(2000).optional(),
  token_endpoint_auth_method: z
    .enum(['none', 'client_secret_post', 'client_secret_basic'])
    .optional(),
  grant_types: z.array(z.string()).optional(),
  response_types: z.array(z.string()).optional(),
  scope: z.string().optional(),
});
export type ClientRegistration = z.infer<typeof ClientRegistration>;

/** A registered client as stored (the secret only as a hash). */
export interface OAuthClient {
  clientId: string;
  clientName: string;
  redirectUris: string[];
  authMethod: 'none' | 'client_secret_post' | 'client_secret_basic';
  secretHash: string | null;
  createdAt: number;
}

/** PKCE S256: BASE64URL(SHA256(verifier)) equals the challenge. Pure. */
export function verifyPkce(verifier: string, challenge: string): boolean {
  // RFC 7636: 43–128 characters from the unreserved set.
  if (!/^[A-Za-z0-9._~-]{43,128}$/.test(verifier)) return false;
  const computed = createHash('sha256').update(verifier).digest('base64url');
  const a = Buffer.from(computed);
  const b = Buffer.from(challenge);
  return a.length === b.length && timingSafeEqual(a, b);
}

/** Compares a presented client secret with the stored hash. Pure. */
export function secretMatches(secret: string, hash: string | null): boolean {
  if (!hash) return false;
  const a = Buffer.from(sha256(secret));
  const b = Buffer.from(hash);
  return a.length === b.length && timingSafeEqual(a, b);
}

/** The authorization request from the consent page. */
export const AuthorizeRequest = z.object({
  response_type: z.literal('code'),
  client_id: z.string().min(1).max(200),
  redirect_uri: z.string().min(1).max(2000),
  code_challenge: z.string().regex(/^[A-Za-z0-9_-]{43}$/),
  code_challenge_method: z.literal('S256'),
  state: z.string().max(2000).optional(),
  scope: z.string().max(500).optional(),
  resource: z.string().max(2000).optional(),
});
export type AuthorizeRequest = z.infer<typeof AuthorizeRequest>;

/**
 * The URL the browser returns to: the client's redirect URI with either
 * the code or an error, plus the client's state and our issuer. Pure.
 */
export function redirectWith(
  redirectUri: string,
  params: Record<string, string | undefined>
): string {
  const url = new URL(redirectUri);
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined) url.searchParams.set(key, value);
  }
  return url.toString();
}

/** Client credentials from a token request: body or Basic header. Pure. */
export function clientCredentials(
  form: URLSearchParams,
  authorization: string | null
): { clientId: string | null; secret: string | null } {
  const basic = /^Basic\s+(.+)$/i.exec(authorization ?? '');
  if (basic?.[1]) {
    const decoded = Buffer.from(basic[1], 'base64').toString('utf8');
    const colon = decoded.indexOf(':');
    if (colon > 0) {
      return {
        clientId: decodeURIComponent(decoded.slice(0, colon)),
        secret: decodeURIComponent(decoded.slice(colon + 1)),
      };
    }
  }
  return {
    clientId: form.get('client_id'),
    secret: form.get('client_secret'),
  };
}

/** Whether the client authenticated as it registered. Pure. */
export function clientAuthenticated(
  client: Pick<OAuthClient, 'authMethod' | 'secretHash'>,
  secret: string | null
): boolean {
  if (client.authMethod === 'none') return true;
  return secret !== null && secretMatches(secret, client.secretHash);
}

/** The token response body. */
export function tokenResponse(access: string, refresh: string) {
  return {
    access_token: access,
    token_type: 'Bearer',
    expires_in: Math.floor(ACCESS_TOKEN_TTL_MS / 1000),
    refresh_token: refresh,
    scope: OAUTH_SCOPE,
  };
}

/** An OAuth error response (RFC 6749 §5.2). */
export function oauthError(
  status: number,
  error: string,
  description?: string
): Response {
  return Response.json(
    { error, ...(description ? { error_description: description } : {}) },
    { status, headers: { ...CORS, 'Cache-Control': 'no-store' } }
  );
}

/**
 * Browser-based MCP clients (e.g. the MCP Inspector) call the metadata,
 * registration and token endpoints from another origin.
 */
export const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers':
    'Authorization, Content-Type, mcp-protocol-version',
};

export function preflight(): Response {
  return new Response(null, { status: 204, headers: CORS });
}
