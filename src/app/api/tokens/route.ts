import { z } from 'zod';
import { adminDb } from '@/lib/server/admin';
import {
  API_TOKENS,
  generateToken,
  hashToken,
  type ApiToken,
} from '@/lib/server/apiTokens';
import { deleteConnection, listConnections } from '@/lib/server/oauthStore';
import { route } from '@/lib/server/route';

const Create = z.object({ name: z.string().trim().min(1).max(80) });
const Remove = z.union([
  z.object({ id: z.string().regex(/^[0-9a-f]{64}$/) }),
  z.object({ clientId: z.string().uuid() }),
]);

/** The API keys (without the keys themselves) and the OAuth connections. */
export const GET = route({}, async () => {
  const db = adminDb();
  const snap = await db
    .collection(API_TOKENS)
    .orderBy('createdAt', 'desc')
    .get();
  const tokens: ApiToken[] = snap.docs.map(doc => ({
    id: doc.id,
    name: doc.get('name') as string,
    createdAt: doc.get('createdAt') as number,
    lastUsedAt: (doc.get('lastUsedAt') as number | null) ?? null,
  }));
  return { tokens, connections: await listConnections(db) };
});

/** Makes a key. It is returned once and stored only as a hash. */
export const POST = route<Record<string, string>, z.infer<typeof Create>>(
  { body: Create },
  async ({ body }) => {
    const token = generateToken();
    await adminDb()
      .collection(API_TOKENS)
      .doc(hashToken(token))
      .set({ name: body.name, createdAt: Date.now(), lastUsedAt: null });
    return { token };
  }
);

/** Revokes a key, or disconnects an OAuth client with all its tokens. */
export const DELETE = route<Record<string, string>, z.infer<typeof Remove>>(
  { body: Remove },
  async ({ body }) => {
    const db = adminDb();
    if ('clientId' in body) await deleteConnection(db, body.clientId);
    else await db.collection(API_TOKENS).doc(body.id).delete();
    return { ok: true };
  }
);
