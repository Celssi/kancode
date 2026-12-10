import type { Firestore } from 'firebase-admin/firestore';
import { resolveLlmConfig, type Env } from '../../shared/llm.ts';
import { localRunnerId } from '../../shared/runnerId.ts';
import {
  RUNNERS_COLLECTION,
  type LocalRunnerStatus,
} from '../../shared/types.ts';

/** Model names from an Ollama `/api/tags` response, sorted. Pure. */
export function ollamaModelNames(tags: unknown): string[] {
  const models = (tags as { models?: unknown })?.models;
  if (!Array.isArray(models)) return [];
  const names = models
    .map((item: { name?: unknown }) => item?.name)
    .filter((name): name is string => typeof name === 'string' && !!name);
  return [...new Set(names)].toSorted();
}

const MODELS_REFRESH_MS = 60_000;

/**
 * How often the heartbeat is written. Every write is also a read for each
 * open browser tab, so keep it slow; LOCAL_RUNNER_ONLINE_MS allows misses.
 */
export const PRESENCE_INTERVAL_MS = 60_000;

/**
 * Announces this machine's dispatcher in `runners/{runnerId}` so the web
 * instances can show the Lokaali / Pilvi toggle, the machines on the
 * dashboard and the installed Ollama models. Never throws.
 */
export function createPresenceWriter(db: Firestore, env: Env) {
  const runnerId = localRunnerId(env);
  let models: string[] = [];
  let modelsAt = 0;

  async function refreshModels(): Promise<void> {
    if (Date.now() - modelsAt < MODELS_REFRESH_MS) return;
    modelsAt = Date.now();
    const base = (resolveLlmConfig(env).anthropicBaseUrl ?? '').replace(
      /\/+$/,
      ''
    );
    if (!base) return;
    try {
      const res = await fetch(`${base}/api/tags`, {
        signal: AbortSignal.timeout(5_000),
      });
      if (res.ok) models = ollamaModelNames(await res.json());
    } catch {
      // Ollama down: keep the last list; the heartbeat still goes out.
    }
  }

  return async function announce(): Promise<void> {
    await refreshModels();
    const status: LocalRunnerStatus = {
      runnerId,
      heartbeatAt: Date.now(),
      defaultModel: env.CLAUDE_MODEL?.trim() || null,
      models,
    };
    await db
      .collection(RUNNERS_COLLECTION)
      .doc(runnerId)
      .set(status)
      .catch(error => console.error('Presence write failed', error));
  };
}
