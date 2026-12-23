import type {
  AppSettings,
  LlmProvider,
  LocalRunnerStatus,
  Ticket,
} from './types.ts';
import { MAX_CONCURRENT_RUNS } from './types.ts';

/** The installation's model choices, one per backend. */
export type LlmSettings = Pick<AppSettings, 'cloudModel' | 'localModel'>;

export type { LlmProvider } from './types.ts';
export { LLM_PROVIDERS } from './types.ts';

export const RUNNER_EXECUTORS = ['cloud_run', 'local'] as const;
export type RunnerExecutor = (typeof RUNNER_EXECUTORS)[number];

export const DEFAULT_GEMINI_MODEL = 'gemini-4-argon';
export const DEFAULT_FLASH_MODEL = 'gemini-3.8-flash';
const DEFAULT_OLLAMA_BASE_URL = 'http://127.0.0.1:11434';

export type Env = Record<string, string | undefined>;

export interface ResolvedLlmConfig {
  provider: LlmProvider;
  model: string;
  reviewModel: string;
  /** Refine and split tickets; cheaper than the coding agent by default. */
  ticketModel: string;
  ollamaBaseUrl: string | undefined;
  geminiProject: string;
  geminiLocation: string;
}

function parseProvider(raw: string | undefined): LlmProvider | null {
  if (raw === 'gemini' || raw === 'ollama') return raw;
  // Old cloud value from the Claude era.
  if (raw === 'anthropic') return 'gemini';
  return null;
}

export function deploymentLlmProvider(env: Env): LlmProvider {
  const explicit = parseProvider(env.KANCODE_LLM_PROVIDER);
  if (explicit) return explicit;
  // Local offline dev expects Ollama unless overridden explicitly.
  if (deploymentRunnerExecutor(env) === 'local') return 'ollama';
  return 'gemini';
}

export function deploymentRunnerExecutor(env: Env): RunnerExecutor {
  return env.KANCODE_RUNNER_EXECUTOR === 'local' ? 'local' : 'cloud_run';
}

/** Runs without a tag are treated as cloud (legacy queue rows). */
export function runExecutorFor(
  run: Pick<{ runnerExecutor?: RunnerExecutor }, 'runnerExecutor'>
): RunnerExecutor {
  return run.runnerExecutor ?? 'cloud_run';
}

export function dispatchClaimsRun(
  run: Pick<{ runnerExecutor?: RunnerExecutor }, 'runnerExecutor'>,
  env: Env
): boolean {
  return runExecutorFor(run) === deploymentRunnerExecutor(env);
}

/** Parallel agent runs; local profile defaults to 1 (one Ollama). Pure. */
export function maxConcurrentRuns(env: Env): number {
  const raw = env.KANCODE_MAX_CONCURRENT_RUNS?.trim();
  if (raw) {
    const n = Number.parseInt(raw, 10);
    if (Number.isFinite(n) && n >= 1) return n;
  }
  if (deploymentRunnerExecutor(env) === 'local') return 1;
  return MAX_CONCURRENT_RUNS;
}

/**
 * Where new runs go: the ticket's own target when it has one, else the
 * board's Lokaali / Pilvi toggle. Pure.
 */
export function runTargetFor(
  settings: Pick<AppSettings, 'runnerTarget'> | null | undefined,
  ticket?: Pick<Ticket, 'runnerTarget'> | null
): RunnerExecutor {
  const target = ticket?.runnerTarget ?? settings?.runnerTarget;
  return target === 'local' ? 'local' : 'cloud_run';
}

/** The local dispatcher writes a heartbeat once a minute (presence.ts). */
export const LOCAL_RUNNER_ONLINE_MS = 3 * 60_000;

/** True while the local dispatcher's heartbeat is fresh. Pure. */
export function localRunnerOnline(
  status: Pick<LocalRunnerStatus, 'heartbeatAt'> | null | undefined,
  now: number
): boolean {
  if (!status || typeof status.heartbeatAt !== 'number') return false;
  return now - status.heartbeatAt < LOCAL_RUNNER_ONLINE_MS;
}

/** The local machines whose heartbeat is fresh, by id. Pure. */
export function onlineRunners<T extends Pick<LocalRunnerStatus, 'heartbeatAt'>>(
  statuses: readonly T[],
  now: number
): T[] {
  return statuses.filter(status => localRunnerOnline(status, now));
}

function cloudModelId(raw: string | undefined): string {
  const value = raw?.trim() ?? '';
  if (!value || value.startsWith('claude-')) return DEFAULT_GEMINI_MODEL;
  return value;
}

/**
 * Resolved LLM settings for agent runs and server-side Gemini calls. The
 * deployment decides the backend; the installation settings pick its model:
 * Gemini (cloud) defaults to Argon, Ollama (local) to the runner's
 * OLLAMA_MODEL. reviewModel follows GEMINI_REVIEW_MODEL when set; otherwise
 * Argon implement uses Flash for review. Ticket refine/split use
 * GEMINI_TICKET_MODEL or Flash. Pure.
 */
export function resolveLlmConfig(
  env: Env,
  settings?: LlmSettings | null
): ResolvedLlmConfig {
  const provider = deploymentLlmProvider(env);
  const model =
    provider === 'ollama'
      ? settings?.localModel?.trim() ||
        env.OLLAMA_MODEL?.trim() ||
        env.CLAUDE_MODEL?.trim() ||
        DEFAULT_GEMINI_MODEL
      : cloudModelId(settings?.cloudModel ?? env.GEMINI_MODEL);
  const reviewOverride =
    env.GEMINI_REVIEW_MODEL?.trim() || env.CLAUDE_REVIEW_MODEL?.trim();
  const reviewModel =
    reviewOverride ||
    (provider === 'gemini' && model === DEFAULT_GEMINI_MODEL
      ? DEFAULT_FLASH_MODEL
      : model);
  const ticketModel =
    provider === 'ollama'
      ? model
      : env.GEMINI_TICKET_MODEL?.trim() || DEFAULT_FLASH_MODEL;

  return {
    provider,
    model,
    reviewModel,
    ticketModel,
    ollamaBaseUrl:
      provider === 'ollama'
        ? env.OLLAMA_BASE_URL?.trim() ||
          env.ANTHROPIC_BASE_URL?.trim() ||
          DEFAULT_OLLAMA_BASE_URL
        : undefined,
    geminiProject:
      env.GOOGLE_CLOUD_PROJECT?.trim() ||
      env.RUNNER_PROJECT_ID?.trim() ||
      'celssi',
    geminiLocation: env.GOOGLE_CLOUD_GEMINI_LOCATION?.trim() || 'eu',
  };
}

/** Env vars the runner needs for Gemini or Ollama. */
export function llmEnvOverrides(
  config: ResolvedLlmConfig,
  _deploymentEnv: Env = process.env as Env
): Record<string, string> {
  if (config.provider === 'ollama') {
    return {
      OLLAMA_BASE_URL: config.ollamaBaseUrl ?? DEFAULT_OLLAMA_BASE_URL,
    };
  }
  return {
    GOOGLE_CLOUD_PROJECT: config.geminiProject,
    GOOGLE_CLOUD_GEMINI_LOCATION: config.geminiLocation,
    GEMINI_MODEL: config.model,
  };
}

export function applyLlmEnv(
  config: ResolvedLlmConfig,
  target: Env = process.env as Env
): void {
  for (const [key, value] of Object.entries(llmEnvOverrides(config, target))) {
    target[key] = value;
  }
}

export function budgetAppliesInUsd(config: ResolvedLlmConfig): boolean {
  return config.provider === 'gemini';
}
