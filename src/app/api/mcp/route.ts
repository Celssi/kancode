import { WebStandardStreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js';
import { adminDb } from '@/lib/server/admin';
import { verifyApiToken } from '@/lib/server/apiTokens';
import { kancodeMcpServer } from '@/lib/server/mcpServer';
import { CORS, mcpChallenge, mcpResource } from '@/lib/server/oauth';
import { publicOrigin, verifyAccessToken } from '@/lib/server/oauthStore';

function rpcError(
  status: number,
  code: number,
  message: string,
  headers?: Record<string, string>
) {
  return Response.json(
    { jsonrpc: '2.0', error: { code, message }, id: null },
    { status, headers }
  );
}

/** An API key (`kc_…`) or an OAuth access token (`kca_…`) is accepted. */
async function authorized(db: ReturnType<typeof adminDb>, request: Request) {
  if (await verifyApiToken(db, request)) return true;
  const header = request.headers.get('authorization') ?? '';
  const match = /^Bearer\s+(\S+)\s*$/i.exec(header);
  if (!match?.[1]) return false;
  return verifyAccessToken(db, match[1], mcpResource(publicOrigin(request)));
}

/**
 * Kancode as a remote MCP server (Streamable HTTP, stateless): every
 * request gets its own server and transport. Clients authenticate with an
 * API key from the app (`Authorization: Bearer kc_…`, e.g. Claude Code) or
 * through OAuth (claude.ai connectors and other clients that discover the
 * authorization server from the 401 challenge).
 */
async function handle(request: Request): Promise<Response> {
  try {
    return await serve(request);
  } catch (error) {
    console.error('MCP request failed', error);
    return rpcError(500, -32603, 'Internal error.');
  }
}

async function serve(request: Request): Promise<Response> {
  const db = adminDb();
  if (!(await authorized(db, request))) {
    return rpcError(401, -32001, 'Invalid or missing credentials.', {
      ...CORS,
      'Access-Control-Expose-Headers': 'WWW-Authenticate',
      'WWW-Authenticate': mcpChallenge(publicOrigin(request)),
    });
  }
  const server = kancodeMcpServer(db);
  const transport = new WebStandardStreamableHTTPServerTransport({
    sessionIdGenerator: undefined,
    enableJsonResponse: true,
  });
  await server.connect(transport);
  try {
    return await transport.handleRequest(request);
  } finally {
    await server.close();
  }
}

export const GET = handle;
export const POST = handle;
export const DELETE = handle;
