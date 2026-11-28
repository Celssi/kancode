import { WebStandardStreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js';
import { adminDb } from '@/lib/server/admin';
import { verifyApiToken } from '@/lib/server/apiTokens';
import { kancodeMcpServer } from '@/lib/server/mcpServer';

/**
 * Kancode as a remote MCP server (Streamable HTTP, stateless): every
 * request gets its own server and transport. Clients authenticate with an
 * API key from the app: `Authorization: Bearer kc_…`.
 */
async function handle(request: Request): Promise<Response> {
  const db = adminDb();
  if (!(await verifyApiToken(db, request))) {
    return Response.json(
      {
        jsonrpc: '2.0',
        error: { code: -32001, message: 'Invalid or missing API key.' },
        id: null,
      },
      { status: 401, headers: { 'WWW-Authenticate': 'Bearer' } }
    );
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
