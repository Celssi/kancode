import { CORS, preflight, protectedResourceMetadata } from '@/lib/server/oauth';
import { publicOrigin } from '@/lib/server/oauthStore';

/**
 * RFC 9728 metadata for the MCP endpoint. Clients ask either the root or
 * the resource-specific path (`…/oauth-protected-resource/api/mcp`).
 * A static document, so it needs neither auth nor the `route()` wrapper.
 */
export function GET(request: Request) {
  return Response.json(protectedResourceMetadata(publicOrigin(request)), {
    headers: CORS,
  });
}

export const OPTIONS = preflight;
