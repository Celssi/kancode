import {
  authorizationServerMetadata,
  CORS,
  preflight,
} from '@/lib/server/oauth';
import { publicOrigin } from '@/lib/server/oauthStore';

/**
 * RFC 8414 metadata: Kancode is its own authorization server. A static
 * document, so it needs neither auth nor the `route()` wrapper.
 */
export function GET(request: Request) {
  return Response.json(authorizationServerMetadata(publicOrigin(request)), {
    headers: CORS,
  });
}

export const OPTIONS = preflight;
