import { WebStandardStreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js';
import { adminDb } from '@/lib/server/admin';
import { verifyApiToken } from '@/lib/server/apiTokens';
import { kancodeMcpServer } from '@/lib/server/mcpServer';

function rpcError(status: number, code: number, message: string) {
  return Response.json(
    { jsonrpc: '2.0', error: { code, message }, id: null },
    {
      status,
      headers: status === 401 ? { 'WWW-Authenticate': 'Bearer' } : undefined,
    }
  );
}

/**
 * Kancode as a remote MCP server (Streamable HTTP, stateless): every
 * request gets its own server and transport. Clients authenticate with an
 * API key from the app: `Authorization: Bearer kc_…`.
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
  if (!(await verifyApiToken(db, request))) {
    return rpcError(401, -32001, 'Invalid or missing API key.');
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
