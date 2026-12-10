import { hostname } from 'node:os';
import type { Env } from './llm.ts';

/** A Firestore-safe machine id: lowercase letters, digits and dashes. Pure. */
export function normalizeRunnerId(raw: string): string {
  const id = raw
    .trim()
    .toLowerCase()
    .replace(/\.local$/, '')
    .replace(/[^a-z0-9-]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return id || 'local';
}

/**
 * This machine's id among the local runners: KANCODE_RUNNER_ID, else the
 * host name. Server only (node:os). The web dev server and the dispatcher on
 * the same machine get the same id.
 */
export function localRunnerId(env: Env): string {
  return normalizeRunnerId(env.KANCODE_RUNNER_ID?.trim() || hostname());
}
