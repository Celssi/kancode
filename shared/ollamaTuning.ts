import type { LlmProvider } from './types.ts';
import type { Env } from './llm.ts';

/** Claude Agent SDK effort; Qwen/Ollama templates may only accept `xhigh`. */
export type SdkEffort = 'low' | 'medium' | 'high' | 'xhigh';

const DEFAULT_PROMPT_ATTEMPTS = 8;
const DEFAULT_AUTO_REQUEUE_MAX = 8;
const DEFAULT_RETRY_BACKOFF_MS = 3000;

function parsePositiveInt(raw: string | undefined, fallback: number): number {
  if (!raw?.trim()) return fallback;
  const n = Number.parseInt(raw, 10);
  return Number.isFinite(n) && n >= 1 ? Math.min(n, 20) : fallback;
}

function parseEffort(raw: string | undefined, fallback: SdkEffort): SdkEffort {
  if (raw === 'low' || raw === 'medium' || raw === 'high' || raw === 'xhigh') {
    return raw;
  }
  return fallback;
}

/** Default effort for local Ollama (Qwen UD-IQ2 rejects medium/low on many builds). */
const DEFAULT_OLLAMA_EFFORT: SdkEffort = 'xhigh';

/** In-run prompt retries when llama-server flakes on tool JSON. */
export function ollamaPromptAttempts(env: Env): number {
  return parsePositiveInt(
    env.KANCODE_OLLAMA_PROMPT_ATTEMPTS,
    DEFAULT_PROMPT_ATTEMPTS
  );
}

/** Whole-run re-queues after a failed implement/resume (WIP kept on branch). */
export function ollamaAutoRequeueMax(env: Env): number {
  return parsePositiveInt(
    env.KANCODE_OLLAMA_AUTO_REQUEUE_MAX,
    DEFAULT_AUTO_REQUEUE_MAX
  );
}

/** Base delay before the next in-run retry (multiplied by attempt index). */
export function ollamaRetryBackoffMs(env: Env): number {
  return parsePositiveInt(
    env.KANCODE_OLLAMA_RETRY_BACKOFF_MS,
    DEFAULT_RETRY_BACKOFF_MS
  );
}

export function agentSdkEffort(
  provider: LlmProvider,
  role: 'implement' | 'assess' | 'review',
  env: Env
): SdkEffort {
  if (provider !== 'ollama') return 'high';
  const defaults: Record<typeof role, SdkEffort> = {
    implement: DEFAULT_OLLAMA_EFFORT,
    assess: DEFAULT_OLLAMA_EFFORT,
    review: DEFAULT_OLLAMA_EFFORT,
  };
  const envKey =
    role === 'implement'
      ? 'KANCODE_OLLAMA_IMPLEMENT_EFFORT'
      : role === 'assess'
        ? 'KANCODE_OLLAMA_ASSESS_EFFORT'
        : 'KANCODE_OLLAMA_REVIEW_EFFORT';
  return parseEffort(env[envKey], defaults[role]);
}
