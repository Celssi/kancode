import type { DocumentReference } from 'firebase-admin/firestore';
import { z } from 'zod';
import { HttpError } from '@shared/errors';
import {
  MCP_PRIVATE_DOC,
  McpServerList,
  mergeSecrets,
  redactServer,
  type McpServerSpec,
} from '@shared/mcp';
import { adminDb } from '@/lib/server/admin';
import { route } from '@/lib/server/route';

const Body = z.object({ servers: McpServerList });

async function projectRefs(id: string) {
  const db = adminDb();
  const project = db.collection('projects').doc(id);
  if (!(await project.get()).exists) {
    throw new HttpError(404, 'Projektia ei löydy.');
  }
  return { project, secrets: db.doc(`projects/${id}/${MCP_PRIVATE_DOC}`) };
}

async function savedServers(ref: DocumentReference): Promise<McpServerSpec[]> {
  const list = McpServerList.safeParse((await ref.get()).get('servers') ?? []);
  return list.success ? list.data : [];
}

/** The project's MCP servers, without secret values. */
export const GET = route<{ id: string }>({}, async ({ params }) => {
  const { secrets } = await projectRefs(params.id);
  return { servers: (await savedServers(secrets)).map(redactServer) };
});

/**
 * Replaces the project's MCP servers. An empty header or env value keeps
 * the saved one, so secrets never have to travel back to the browser.
 */
export const PUT = route<{ id: string }, z.infer<typeof Body>>(
  { body: Body },
  async ({ params, body }) => {
    const { project, secrets } = await projectRefs(params.id);
    const servers = mergeSecrets(await savedServers(secrets), body.servers);
    await secrets.set({ servers, updatedAt: Date.now() });
    await project.update({
      mcpServerNames: servers.map(s => s.name),
      updatedAt: Date.now(),
    });
    return { servers: servers.map(redactServer) };
  }
);
