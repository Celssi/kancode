import type { Firestore } from 'firebase-admin/firestore';
import {
  maxConcurrentRuns,
  resolveLlmConfig,
  type Env,
  type LlmSettings,
} from '../../shared/llm.ts';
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

/** An Ollama model name with its tag: `qwen` means `qwen:latest`. Pure. */
function tagged(name: string): string {
  const trimmed = name.trim();
  return trimmed.includes(':') ? trimmed : `${trimmed}:latest`;
}

/** `qwen:latest` and `qwen` are the same Ollama model. Pure. */
function sameModel(a: string, b: string): boolean {
  return tagged(a) === tagged(b);
}

/**
 * Why this machine cannot take runs, in Finnish for the dashboard. Pure.
 * A run on a machine without Ollama or the model fails in seconds, and the
 * failed run would hand the machine the next one.
 */
export function runnerProblems(input: {
  reachable: boolean;
  models: readonly string[];
  model: string;
}): string[] {
  if (!input.reachable) return ['Ollama ei vastaa.'];
  if (!input.models.some(name => sameModel(name, input.model))) {
    return [`Mallia ${input.model} ei ole asennettu (ollama pull / create).`];
  }
  return [];
}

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
export function createPresenceWriter(
  db: Firestore,
  env: Env,
  settings: () => LlmSettings | null
) {
  const runnerId = localRunnerId(env);
  let models: string[] = [];
  let reachable = false;
  let modelsAt = 0;

  async function refreshModels(): Promise<void> {
    if (Date.now() - modelsAt < MODELS_REFRESH_MS) return;
    modelsAt = Date.now();
    const base = (resolveLlmConfig(env).ollamaBaseUrl ?? '').replace(
      /\/+$/,
      ''
    );
    if (!base) return;
    try {
      const res = await fetch(`${base}/api/tags`, {
        signal: AbortSignal.timeout(5_000),
      });
      reachable = res.ok;
      if (res.ok) models = ollamaModelNames(await res.json());
    } catch {
      // Ollama down: keep the last list; the heartbeat still goes out.
      reachable = false;
    }
  }

  /** Writes the heartbeat; returns this machine's problems (empty: ready). */
  return async function announce(): Promise<string[]> {
    await refreshModels();
    const problems = runnerProblems({
      reachable,
      models,
      model: resolveLlmConfig(env, settings()).model,
    });
    const status: LocalRunnerStatus = {
      runnerId,
      problems,
      heartbeatAt: Date.now(),
      defaultModel:
        env.OLLAMA_MODEL?.trim() || env.CLAUDE_MODEL?.trim() || null,
      models,
      maxRuns: maxConcurrentRuns(env),
    };
    await db
      .collection(RUNNERS_COLLECTION)
      .doc(runnerId)
      .set(status)
      .catch(error => console.error('Presence write failed', error));
    return problems;
  };
}
