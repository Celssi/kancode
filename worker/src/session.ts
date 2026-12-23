import { setTimeout as sleep } from 'node:timers/promises';
import type { McpServerConfig } from './mcpConfig.ts';
import { budgetAppliesInUsd, type Env } from '../../shared/llm.ts';
import {
  ollamaPromptAttempts,
  ollamaRetryBackoffMs,
} from '../../shared/ollamaTuning.ts';
import { runAgent, type AgentOutcome } from './agent.ts';
import type { EventLog } from './events.ts';
import {
  isImageInputError,
  isRetryableGeminiError,
  isRetryableOllamaError,
  retryPlan,
} from './llmRetry.ts';
import type { AgentLimits } from './limits.ts';
import type { InFlightMetrics } from './lifecycle.ts';

/** Ollama runs do not report USD cost; keep the SDK turn loop unblocked. */
const LOCAL_BUDGET_USD = 99_999;

/** Below this, a new conversation could not do anything useful. */
const MIN_BUDGET_USD = 0.25;

export interface RunTotals {
  cost: number;
  turns: number;
  inputTokens: number;
  outputTokens: number;
}

/**
 * The implementing agent's conversation. Follow-up prompts (failed checks,
 * review findings) resume the same session, and cost/turns add up.
 */
export class AgentSession {
  private readonly totals: RunTotals;
  private last: AgentOutcome | null = null;
  private readonly cwd: string;
  private readonly appendRules: string;
  private readonly log: EventLog;
  readonly limits: AgentLimits;
  private readonly mcpServers: Record<string, McpServerConfig>;
  private readonly onTotals?: () => void;
  private readonly onLiveMetrics?: (metrics: InFlightMetrics) => void;

  constructor(options: {
    cwd: string;
    agentNotes: string;
    log: EventLog;
    /** The run's totals, which this session adds to. */
    totals: RunTotals;
    limits: AgentLimits;
    /** The project's MCP servers, by name. */
    mcpServers?: Record<string, McpServerConfig>;
    onTotals?: () => void;
    onLiveMetrics?: (metrics: InFlightMetrics) => void;
  }) {
    this.cwd = options.cwd;
    this.mcpServers = options.mcpServers ?? {};
    this.limits = options.limits;
    this.totals = options.totals;
    this.log = options.log;
    this.appendRules = options.agentNotes
      ? `Project-specific instructions from the owner:\n${options.agentNotes}`
      : '';
    this.onTotals = options.onTotals;
    this.onLiveMetrics = options.onLiveMetrics;
  }

  /** The latest outcome; throws before the first prompt. */
  get outcome(): AgentOutcome {
    if (!this.last) throw new Error('The agent has not run yet.');
    return this.last;
  }

  /** What the run may still spend, reviews included. */
  get remainingBudgetUsd(): number {
    if (!budgetAppliesInUsd(this.limits.llm)) return LOCAL_BUDGET_USD;
    return Math.max(0, this.limits.runBudgetUsd - this.totals.cost);
  }

  async prompt(
    prompt: string,
    options: { assess?: boolean } = {}
  ): Promise<AgentOutcome> {
    const budget = this.remainingBudgetUsd;
    if (budgetAppliesInUsd(this.limits.llm) && budget < MIN_BUDGET_USD) {
      const limit = this.limits.runBudgetUsd.toFixed(2);
      throw new Error(`Ajon budjetti (${limit} $) on käytetty.`);
    }
    this.onLiveMetrics?.({ inputTokens: 0, outputTokens: 0 });
    const env = process.env as Env;
    const attempts =
      this.limits.llm.provider === 'ollama' ? ollamaPromptAttempts(env) : 2;
    const backoffMs =
      this.limits.llm.provider === 'ollama' ? ollamaRetryBackoffMs(env) : 2000;
    const sessionBeforePrompt = this.last;
    let outcome: AgentOutcome | null = null;
    for (let attempt = 1; attempt <= attempts; attempt++) {
      const plan = retryPlan({
        attempt,
        prompt,
        before: sessionBeforePrompt?.sessionId ?? null,
        failed: outcome?.sessionId ?? null,
        imageError: isImageInputError(outcome?.summary ?? ''),
      });
      outcome = await runAgent({
        cwd: this.cwd,
        prompt: plan.prompt,
        appendRules: this.appendRules,
        log: this.log,
        resume: plan.resume,
        model: this.limits.model,
        maxBudgetUsd: budget,
        maxTurns: this.limits.maxTurns,
        assess: options.assess,
        mcpServers: this.mcpServers,
        onLiveMetrics: metrics => this.onLiveMetrics?.(metrics),
        llmProvider: this.limits.llm.provider,
      });
      this.addCost(
        outcome.costUsd,
        outcome.turns,
        outcome.inputTokens,
        outcome.outputTokens
      );
      if (!outcome.isError) {
        this.last = outcome;
        break;
      }
      const detail = outcome.summary ?? '';
      const retryable =
        this.limits.llm.provider === 'ollama'
          ? isRetryableOllamaError(detail)
          : isRetryableGeminiError(detail);
      if (attempt === attempts || !retryable) {
        this.last = outcome;
        break;
      }
      this.log.add(
        'status',
        this.limits.llm.provider === 'ollama'
          ? `Ollama katkaisi työkalukutsun, uusi yritys ${attempt + 1}/${attempts}…`
          : `Gemini katkesi, uusi yritys ${attempt + 1}/${attempts}…`
      );
      await sleep(backoffMs * attempt);
    }
    if (outcome?.isError) this.last = outcome;
    this.onLiveMetrics?.({ inputTokens: 0, outputTokens: 0 });
    return outcome!;
  }

  /** Cost of other agents in the run (the reviewer). */
  addCost(costUsd: number, turns: number, inputTokens = 0, outputTokens = 0) {
    const usd = budgetAppliesInUsd(this.limits.llm) ? costUsd : 0;
    this.totals.cost += usd;
    this.totals.turns += turns;
    this.totals.inputTokens += inputTokens;
    this.totals.outputTokens += outputTokens;
    this.onTotals?.();
  }
}
