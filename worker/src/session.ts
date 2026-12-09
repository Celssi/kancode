import type { McpServerConfig } from '@anthropic-ai/claude-agent-sdk';
import { budgetAppliesInUsd } from '../../shared/llm.ts';
import { runAgent, type AgentOutcome } from './agent.ts';
import type { EventLog } from './events.ts';
import type { AgentLimits } from './limits.ts';

/** Ollama runs do not report USD cost; keep the SDK turn loop unblocked. */
const LOCAL_BUDGET_USD = 99_999;

/** Below this, a new conversation could not do anything useful. */
const MIN_BUDGET_USD = 0.25;

export interface RunTotals {
  cost: number;
  turns: number;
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

  constructor(options: {
    cwd: string;
    agentNotes: string;
    log: EventLog;
    /** The run's totals, which this session adds to. */
    totals: RunTotals;
    limits: AgentLimits;
    /** The project's MCP servers, by name. */
    mcpServers?: Record<string, McpServerConfig>;
  }) {
    this.cwd = options.cwd;
    this.mcpServers = options.mcpServers ?? {};
    this.limits = options.limits;
    this.totals = options.totals;
    this.log = options.log;
    this.appendRules = options.agentNotes
      ? `Project-specific instructions from the owner:\n${options.agentNotes}`
      : '';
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
    const outcome = await runAgent({
      cwd: this.cwd,
      prompt,
      appendRules: this.appendRules,
      log: this.log,
      resume: this.last?.sessionId,
      model: this.limits.model,
      maxBudgetUsd: budget,
      maxTurns: this.limits.maxTurns,
      assess: options.assess,
      mcpServers: this.mcpServers,
    });
    this.addCost(outcome.costUsd, outcome.turns);
    this.last = outcome;
    return outcome;
  }

  /** Cost of other agents in the run (the reviewer). */
  addCost(costUsd: number, turns: number) {
    this.totals.cost += costUsd;
    this.totals.turns += turns;
  }
}
