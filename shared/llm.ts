import type { AppSettings, LlmProvider, Project } from './types.ts';
import { MAX_CONCURRENT_RUNS } from './types.ts';

export type LlmDefaults = Pick<
  AppSettings,
  'defaultAgentModel' | 'defaultAgentLlmProvider'
>;

export type { LlmProvider } from './types.ts';
export { LLM_PROVIDERS } from './types.ts';

export const RUNNER_EXECUTORS = ['cloud_run', 'local'] as const;
export type RunnerExecutor = (typeof RUNNER_EXECUTORS)[number];

export const DEFAULT_ANTHROPIC_MODEL = 'claude-opus-5-5';
const DEFAULT_OLLAMA_BASE_URL = 'http://127.0.0.1:11434';

export type Env = Record<string, string | undefined>;

export interface ResolvedLlmConfig {
  provider: LlmProvider;
  model: string;
  reviewModel: string;
  anthropicBaseUrl: string | undefined;
  anthropicApiKey: string;
  anthropicAuthToken: string | undefined;
}

export type LlmProject = Pick<Project, 'agentModel' | 'agentLlmProvider'>;

function parseProvider(raw: string | undefined): LlmProvider | null {
  if (raw === 'anthropic' || raw === 'ollama') return raw;
  return null;
}

export function deploymentLlmProvider(env: Env): LlmProvider {
  const explicit = parseProvider(env.KANCODE_LLM_PROVIDER);
  if (explicit) return explicit;
  // Local offline dev expects Ollama unless overridden explicitly.
  if (deploymentRunnerExecutor(env) === 'local') return 'ollama';
  return 'anthropic';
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

/** Provider: project, then installation default, then deployment env. Pure. */
export function projectLlmProvider(
  project: LlmProject | null | undefined,
  env: Env,
  defaults?: LlmDefaults | null
): LlmProvider {
  const override =
    project?.agentLlmProvider ?? defaults?.defaultAgentLlmProvider;
  if (override) return override;
  return deploymentLlmProvider(env);
}

/**
 * Resolved LLM settings for agent runs and server-side Claude calls.
 * reviewModel follows CLAUDE_REVIEW_MODEL when set, else implementation model.
 */
export function resolveLlmConfig(
  project: LlmProject | null | undefined,
  env: Env,
  defaults?: LlmDefaults | null
): ResolvedLlmConfig {
  const provider = projectLlmProvider(project, env, defaults);
  const model =
    project?.agentModel?.trim() ||
    defaults?.defaultAgentModel?.trim() ||
    env.CLAUDE_MODEL?.trim() ||
    DEFAULT_ANTHROPIC_MODEL;
  const reviewModel = env.CLAUDE_REVIEW_MODEL?.trim() || model;

  if (provider === 'ollama') {
    return {
      provider,
      model,
      reviewModel,
      anthropicBaseUrl:
        env.ANTHROPIC_BASE_URL?.trim() || DEFAULT_OLLAMA_BASE_URL,
      anthropicApiKey: env.ANTHROPIC_API_KEY?.trim() ?? '',
      anthropicAuthToken: env.ANTHROPIC_AUTH_TOKEN?.trim() || 'ollama',
    };
  }

  return {
    provider,
    model,
    reviewModel,
    anthropicBaseUrl: env.ANTHROPIC_BASE_URL?.trim() || undefined,
    anthropicApiKey: env.ANTHROPIC_API_KEY?.trim() ?? '',
    anthropicAuthToken: env.ANTHROPIC_AUTH_TOKEN?.trim() || undefined,
  };
}

const DEFAULT_OLLAMA_MAX_OUTPUT_TOKENS = '65536';

/** Env vars the Claude Agent SDK / Anthropic client read for routing. */
export function llmEnvOverrides(
  config: ResolvedLlmConfig,
  deploymentEnv: Env = process.env as Env
): Record<string, string> {
  const env: Record<string, string> = {
    ANTHROPIC_API_KEY: config.anthropicApiKey,
  };
  if (config.anthropicBaseUrl) {
    env.ANTHROPIC_BASE_URL = config.anthropicBaseUrl;
  }
  if (config.anthropicAuthToken) {
    env.ANTHROPIC_AUTH_TOKEN = config.anthropicAuthToken;
  }
  const maxOutput = deploymentEnv.CLAUDE_CODE_MAX_OUTPUT_TOKENS?.trim();
  if (maxOutput) {
    env.CLAUDE_CODE_MAX_OUTPUT_TOKENS = maxOutput;
  } else if (config.provider === 'ollama') {
    // Ollama runs via the Claude Agent SDK default cap (32k) is easy to hit on long turns.
    env.CLAUDE_CODE_MAX_OUTPUT_TOKENS = DEFAULT_OLLAMA_MAX_OUTPUT_TOKENS;
  }
  return env;
}

export function applyLlmEnv(
  config: ResolvedLlmConfig,
  target: Env = process.env as Env
): void {
  for (const [key, value] of Object.entries(llmEnvOverrides(config, target))) {
    target[key] = value;
  }
}

export function requiresAnthropicApiKey(config: ResolvedLlmConfig): boolean {
  return config.provider === 'anthropic';
}

export function budgetAppliesInUsd(config: ResolvedLlmConfig): boolean {
  return config.provider === 'anthropic';
}
