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

function parseNonNegativeInt(
  raw: string | undefined,
  fallback: number
): number {
  if (!raw?.trim()) return fallback;
  const n = Number.parseInt(raw, 10);
  return Number.isFinite(n) && n >= 0 ? Math.min(n, 20) : fallback;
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

/** Ollama review: one fix round by default, since each round reruns everything. */
const DEFAULT_OLLAMA_REVIEW_FIX_ROUNDS = 1;

/**
 * How many times the implementer fixes review findings. Cloud runs keep the
 * product default; Ollama defaults to fewer (KANCODE_OLLAMA_REVIEW_FIX_ROUNDS,
 * 0 = review once, no fixes), never more than the product default. Pure.
 */
export function reviewFixRounds(
  provider: LlmProvider,
  productDefault: number,
  env: Env
): number {
  if (provider !== 'ollama') return productDefault;
  return Math.min(
    productDefault,
    parseNonNegativeInt(
      env.KANCODE_OLLAMA_REVIEW_FIX_ROUNDS,
      DEFAULT_OLLAMA_REVIEW_FIX_ROUNDS
    )
  );
}

/**
 * Ollama keep_alive for the warm-up ping: how long the model stays loaded
 * after a request. Default -1 (until Ollama stops) so setup and test phases
 * do not unload it. Pure.
 */
export function ollamaKeepAlive(env: Env): string {
  return env.KANCODE_OLLAMA_KEEP_ALIVE?.trim() || '-1';
}

/** Below this context window the Claude Code prompt and tools barely fit. */
export const MIN_OLLAMA_CONTEXT = 32_768;

const DEFAULT_OLLAMA_CONTEXT_WINDOW = 65_536;

/**
 * The local model's context window (KANCODE_OLLAMA_CONTEXT_WINDOW, default
 * 64k). It must match Ollama's num_ctx: Claude Code does not know a local
 * model's window and would let the conversation fill it, and llama-server
 * then cuts the reply off mid tool call ("unexpected end of JSON input"). Pure.
 */
export function ollamaContextWindow(env: Env): number {
  const raw = env.KANCODE_OLLAMA_CONTEXT_WINDOW?.trim();
  const n = raw ? Number.parseInt(raw, 10) : NaN;
  return Number.isFinite(n) && n >= MIN_OLLAMA_CONTEXT
    ? n
    : DEFAULT_OLLAMA_CONTEXT_WINDOW;
}

/**
 * Whether the risk assessment runs in its own session, so the implementer
 * gets only the plan and not the whole assessment transcript. On for Ollama
 * unless KANCODE_OLLAMA_SEPARATE_ASSESS=0. Pure.
 */
export function separateAssessSession(
  provider: LlmProvider,
  env: Env
): boolean {
  if (provider !== 'ollama') return false;
  return env.KANCODE_OLLAMA_SEPARATE_ASSESS?.trim() !== '0';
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
