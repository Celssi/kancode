import { createHash, randomBytes } from 'node:crypto';
import type { Firestore } from 'firebase-admin/firestore';

/*
 * API keys for clients that cannot sign in with Firebase, such as MCP
 * clients. Only a SHA-256 of the key is stored; the key itself is shown
 * once, when it is made.
 */

export const API_TOKENS = 'apiTokens';
const PREFIX = 'kc_';

export interface ApiToken {
  id: string;
  name: string;
  createdAt: number;
  lastUsedAt: number | null;
}

/** A new key: the prefix and 32 random bytes. */
export function generateToken(): string {
  return PREFIX + randomBytes(32).toString('base64url');
}

/** The key's document id. Pure. */
export function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

/** The key from an `Authorization: Bearer kc_…` header, or null. Pure. */
export function bearerToken(header: string | null): string | null {
  const match = /^Bearer\s+(kc_[A-Za-z0-9_-]{20,})\s*$/.exec(header ?? '');
  return match?.[1] ?? null;
}

/** Whether a request carries a valid key; notes when the key was used. */
export async function verifyApiToken(
  db: Firestore,
  request: Request
): Promise<boolean> {
  const token = bearerToken(request.headers.get('authorization'));
  if (!token) return false;
  const ref = db.collection(API_TOKENS).doc(hashToken(token));
  const snap = await ref.get();
  if (!snap.exists) return false;
  const lastUsedAt = (snap.get('lastUsedAt') as number | null) ?? 0;
  // One write an hour is enough to show the key is in use.
  if (Date.now() - lastUsedAt > 60 * 60 * 1000) {
    await ref.update({ lastUsedAt: Date.now() });
  }
  return true;
}
