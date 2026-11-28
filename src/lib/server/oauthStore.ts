import { randomUUID } from 'node:crypto';
import type { Firestore } from 'firebase-admin/firestore';
import {
  ACCESS_TOKEN_TTL_MS,
  CODE_TTL_MS,
  generateSecret,
  PREFIX,
  REFRESH_TOKEN_TTL_MS,
  sha256,
  type ClientRegistration,
  type OAuthClient,
} from '@/lib/server/oauth';

/*
 * OAuth state in Firestore, server-only (the rules deny clients): clients,
 * one-time authorization codes, and tokens. Codes and tokens are stored
 * only as SHA-256 hashes, like API keys.
 */

const CLIENTS = 'oauthClients';
const CODES = 'oauthCodes';
const TOKENS = 'oauthTokens';

/** The public origin: APP_URL in production, the request's own otherwise. */
export function publicOrigin(request: Request): string {
  const configured = process.env.APP_URL;
  if (configured) return configured.replace(/\/+$/, '');
  return new URL(request.url).origin;
}

export async function registerClient(
  db: Firestore,
  registration: ClientRegistration
): Promise<{ client: OAuthClient; secret: string | null }> {
  const authMethod = registration.token_endpoint_auth_method ?? 'none';
  const secret = authMethod === 'none' ? null : generateSecret(PREFIX.secret);
  const client: OAuthClient = {
    clientId: randomUUID(),
    clientName: registration.client_name?.trim() || 'MCP-asiakas',
    redirectUris: registration.redirect_uris,
    authMethod,
    secretHash: secret ? sha256(secret) : null,
    createdAt: Date.now(),
  };
  await db.collection(CLIENTS).doc(client.clientId).set(client);
  return { client, secret };
}

export async function getClient(
  db: Firestore,
  clientId: string
): Promise<OAuthClient | null> {
  const snap = await db.collection(CLIENTS).doc(clientId).get();
  return snap.exists ? (snap.data() as OAuthClient) : null;
}

interface CodeDoc {
  clientId: string;
  redirectUri: string;
  codeChallenge: string;
  resource: string;
  expiresAt: number;
}

/** A one-time code for an approved authorization request. */
export async function createCode(
  db: Firestore,
  grant: Omit<CodeDoc, 'expiresAt'>
): Promise<string> {
  const code = generateSecret(PREFIX.code);
  await db
    .collection(CODES)
    .doc(sha256(code))
    .set({ ...grant, expiresAt: Date.now() + CODE_TTL_MS });
  return code;
}

/** Takes a code: it is deleted whether or not it is still valid. */
export async function consumeCode(
  db: Firestore,
  code: string
): Promise<CodeDoc | null> {
  const ref = db.collection(CODES).doc(sha256(code));
  return db.runTransaction(async tx => {
    const snap = await tx.get(ref);
    if (!snap.exists) return null;
    tx.delete(ref);
    const grant = snap.data() as CodeDoc;
    return grant.expiresAt >= Date.now() ? grant : null;
  });
}

interface TokenDoc {
  kind: 'access' | 'refresh';
  clientId: string;
  resource: string;
  expiresAt: number;
  createdAt: number;
}

/** A new access and refresh token pair for a client. */
export async function issueTokens(
  db: Firestore,
  clientId: string,
  resource: string
): Promise<{ access: string; refresh: string }> {
  const now = Date.now();
  const access = generateSecret(PREFIX.access);
  const refresh = generateSecret(PREFIX.refresh);
  const batch = db.batch();
  batch.set(db.collection(TOKENS).doc(sha256(access)), {
    kind: 'access',
    clientId,
    resource,
    expiresAt: now + ACCESS_TOKEN_TTL_MS,
    createdAt: now,
  } satisfies TokenDoc);
  batch.set(db.collection(TOKENS).doc(sha256(refresh)), {
    kind: 'refresh',
    clientId,
    resource,
    expiresAt: now + REFRESH_TOKEN_TTL_MS,
    createdAt: now,
  } satisfies TokenDoc);
  await batch.commit();
  await db.collection(CLIENTS).doc(clientId).update({ lastUsedAt: now });
  return { access, refresh };
}

/**
 * Takes a refresh token for rotation: it is deleted, and returned when it
 * belonged to this client and has not expired.
 */
export async function consumeRefreshToken(
  db: Firestore,
  token: string,
  clientId: string
): Promise<TokenDoc | null> {
  if (!token.startsWith(PREFIX.refresh)) return null;
  const ref = db.collection(TOKENS).doc(sha256(token));
  return db.runTransaction(async tx => {
    const snap = await tx.get(ref);
    if (!snap.exists) return null;
    const doc = snap.data() as TokenDoc;
    if (doc.kind !== 'refresh' || doc.clientId !== clientId) return null;
    tx.delete(ref);
    return doc.expiresAt >= Date.now() ? doc : null;
  });
}

/** Whether an access token is valid for the MCP resource. */
export async function verifyAccessToken(
  db: Firestore,
  token: string,
  resource: string
): Promise<boolean> {
  if (!token.startsWith(PREFIX.access)) return false;
  const snap = await db.collection(TOKENS).doc(sha256(token)).get();
  if (!snap.exists) return false;
  const doc = snap.data() as TokenDoc;
  return (
    doc.kind === 'access' &&
    doc.resource === resource &&
    doc.expiresAt >= Date.now()
  );
}

/** Deletes one token (RFC 7009); unknown tokens are not an error. */
export async function revokeToken(
  db: Firestore,
  token: string,
  clientId: string
): Promise<void> {
  const ref = db.collection(TOKENS).doc(sha256(token));
  const snap = await ref.get();
  if (snap.exists && snap.get('clientId') === clientId) await ref.delete();
}

/** A connected client as the settings dialog shows it. */
export interface OAuthConnection {
  clientId: string;
  clientName: string;
  createdAt: number;
  lastUsedAt: number | null;
}

/** Clients that have been approved (they hold or held tokens). */
export async function listConnections(
  db: Firestore
): Promise<OAuthConnection[]> {
  const snap = await db
    .collection(CLIENTS)
    .orderBy('createdAt', 'desc')
    .limit(50)
    .get();
  return snap.docs
    .filter(doc => doc.get('approvedAt'))
    .map(doc => ({
      clientId: doc.id,
      clientName: doc.get('clientName') as string,
      createdAt: doc.get('approvedAt') as number,
      lastUsedAt: (doc.get('lastUsedAt') as number | undefined) ?? null,
    }));
}

/** Marks a client approved by the owner, so it is listed. */
export async function markApproved(db: Firestore, clientId: string) {
  await db.collection(CLIENTS).doc(clientId).update({ approvedAt: Date.now() });
}

/** Disconnects a client: it and all its tokens are deleted. */
export async function deleteConnection(db: Firestore, clientId: string) {
  const tokens = await db
    .collection(TOKENS)
    .where('clientId', '==', clientId)
    .get();
  const batch = db.batch();
  tokens.docs.forEach(doc => batch.delete(doc.ref));
  batch.delete(db.collection(CLIENTS).doc(clientId));
  await batch.commit();
}

/** Deletes expired codes and tokens; the tick calls this. */
export async function purgeExpired(db: Firestore): Promise<number> {
  const now = Date.now();
  const expired = await Promise.all(
    [CODES, TOKENS].map(name =>
      db.collection(name).where('expiresAt', '<', now).limit(400).get()
    )
  );
  const docs = expired.flatMap(snap => snap.docs);
  if (docs.length === 0) return 0;
  const batch = db.batch();
  docs.forEach(doc => batch.delete(doc.ref));
  await batch.commit();
  return docs.length;
}
