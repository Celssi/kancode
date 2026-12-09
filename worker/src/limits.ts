import { resolveLlmConfig, type LlmSettings } from '../../shared/llm.ts';
import type { Project } from '../../shared/types.ts';

export interface AgentLimits {
  /** Model of the implementing agent. */
  model: string;
  /** Model of the reviewer. */
  reviewModel: string;
  /** Resolved LLM backend for this run. */
  llm: ReturnType<typeof resolveLlmConfig>;
  /** Spending limit for the whole run, reviews included. */
  runBudgetUsd: number;
  /** Turn limit for each agent conversation. */
  maxTurns: number;
}

type Env = Record<string, string | undefined>;

const DEFAULT_RUN_BUDGET_USD = 20;
const DEFAULT_MAX_TURNS = 250;

/** A positive number, or null for anything else. */
function positive(value: unknown): number | null {
  const n = typeof value === 'string' ? Number(value) : value;
  return typeof n === 'number' && Number.isFinite(n) && n > 0 ? n : null;
}

/**
 * The agent's model (installation settings, see resolveLlmConfig) and
 * limits: the project's settings, then the runner's environment, then
 * built-in defaults. Pure.
 */
export function agentLimits(
  project: Pick<Project, 'maxRunBudgetUsd' | 'maxTurns'>,
  env: Env,
  settings?: LlmSettings | null
): AgentLimits {
  const llm = resolveLlmConfig(env, settings);
  return {
    model: llm.model,
    reviewModel: llm.reviewModel,
    llm,
    runBudgetUsd:
      positive(project.maxRunBudgetUsd) ??
      positive(env.MAX_RUN_BUDGET_USD) ??
      DEFAULT_RUN_BUDGET_USD,
    maxTurns: Math.round(
      positive(project.maxTurns) ??
        positive(env.MAX_RUN_TURNS) ??
        DEFAULT_MAX_TURNS
    ),
  };
}
