import {
  DEFAULT_GEMINI_MODEL,
  deploymentLlmProvider,
  deploymentRunnerExecutor,
  maxConcurrentRuns,
  type Env,
} from '@shared/llm';

let warnedLocalRunner = false;

/** Log once if a production build points at a local runner by mistake. */
export function warnIfLocalRunnerInProduction(env: Env = process.env): void {
  if (warnedLocalRunner) return;
  if (deploymentRunnerExecutor(env) !== 'local') return;
  if (env.NODE_ENV !== 'production') return;
  if (env.KANCODE_ALLOW_LOCAL_RUNNER === '1') return;
  warnedLocalRunner = true;
  console.error(
    'KANCODE_RUNNER_EXECUTOR=local in production without KANCODE_ALLOW_LOCAL_RUNNER=1. ' +
      'Agent runs will not start on Cloud Run; fix deployment env.'
  );
}

export function deploymentSummary(env: Env = process.env) {
  return {
    runnerExecutor: deploymentRunnerExecutor(env),
    llmProvider: deploymentLlmProvider(env),
    defaultModel:
      env.OLLAMA_MODEL?.trim() ||
      env.GEMINI_MODEL?.trim() ||
      DEFAULT_GEMINI_MODEL,
    maxConcurrentRuns: maxConcurrentRuns(env),
  };
}

function envOllamaBase(env: Env): string {
  const raw = env.OLLAMA_BASE_URL?.trim() || env.ANTHROPIC_BASE_URL?.trim();
  if (raw) return raw.replace(/\/$/, '');
  return 'http://127.0.0.1:11434';
}

/** Best-effort check that Ollama answers on the configured base URL. */
export async function ollamaReachable(
  env: Env = process.env,
  timeoutMs = 1500
): Promise<boolean> {
  if (deploymentLlmProvider(env) !== 'ollama') return false;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(envOllamaBase(env) + '/api/tags', {
      signal: controller.signal,
    });
    return response.ok;
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
}
