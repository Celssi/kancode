import {
  deploymentLlmProvider,
  resolveLlmConfig,
  type Env,
  type LlmSettings,
} from '../../shared/llm.ts';
import {
  MIN_OLLAMA_CONTEXT,
  ollamaContextWindow,
  ollamaKeepAlive,
} from '../../shared/ollamaTuning.ts';

/**
 * Fallback dispatch poll. Locally the queue listener starts runs at once, so
 * the poll only catches stale runs and missed events; it is slow to save
 * Firestore reads.
 */
export function dispatchIntervalMs(env: Env): number {
  const explicit = Number(env.KANCODE_DISPATCH_INTERVAL_MS);
  if (Number.isFinite(explicit) && explicit > 0) return explicit;
  return env.KANCODE_RUNNER_EXECUTOR === 'local' ? 5 * 60_000 : 30_000;
}

/**
 * Context window of `model` from an Ollama `/api/ps` response, or null when
 * the model is not loaded or the server does not report it. Pure.
 */
export function loadedContextLength(ps: unknown, model: string): number | null {
  const models = (ps as { models?: unknown })?.models;
  if (!Array.isArray(models)) return null;
  const entry = models.find(
    (item: { name?: unknown; model?: unknown }) =>
      item?.name === model || item?.model === model
  ) as { context_length?: unknown } | undefined;
  const length = entry?.context_length;
  return typeof length === 'number' && length > 0 ? length : null;
}

/**
 * Keeps the local model loaded between runs and warns once when its context
 * window is too small for the Claude Code prompt. Never throws: a server
 * without these endpoints (llama-server) is simply skipped.
 */
export function createOllamaWarmer(env: Env) {
  let warnedContext = false;
  let unsupported = false;
  return async function warm(settings?: LlmSettings | null): Promise<void> {
    if (unsupported || deploymentLlmProvider(env) !== 'ollama') return;
    const llm = resolveLlmConfig(env, settings);
    const base = (llm.anthropicBaseUrl ?? '').replace(/\/+$/, '');
    if (!base) return;
    try {
      const generate = await fetch(`${base}/api/generate`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          model: llm.model,
          keep_alive: ollamaKeepAlive(env),
        }),
        signal: AbortSignal.timeout(120_000),
      });
      if (generate.status === 404) {
        unsupported = true;
        return;
      }
      if (warnedContext) return;
      const ps = await fetch(`${base}/api/ps`, {
        signal: AbortSignal.timeout(10_000),
      });
      if (!ps.ok) return;
      const length = loadedContextLength(await ps.json(), llm.model);
      if (length !== null && length < MIN_OLLAMA_CONTEXT) {
        warnedContext = true;
        console.error(
          `Varoitus: ${llm.model} on ladattu ${length} tokenin kontekstilla. Claude Code -kehote ja työkalut tarvitsevat vähintään ${MIN_OLLAMA_CONTEXT}; aseta OLLAMA_CONTEXT_LENGTH tai num_ctx Modelfileen.`
        );
      } else if (length !== null && length < ollamaContextWindow(env)) {
        warnedContext = true;
        console.error(
          `Varoitus: ${llm.model} on ladattu ${length} tokenin kontekstilla, mutta KANCODE_OLLAMA_CONTEXT_WINDOW on ${ollamaContextWindow(env)}. Keskustelu täyttää kontekstin ennen tiivistystä, ja työkalukutsut katkeavat; aseta ne samoiksi.`
        );
      } else if (length !== null) {
        warnedContext = true;
      }
    } catch (error) {
      console.error('Ollaman lämmitys epäonnistui', error);
    }
  };
}
