import { runAgent, type AgentOutcome } from './agent.ts';
import type { EventLog } from './events.ts';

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

  constructor(options: {
    cwd: string;
    agentNotes: string;
    log: EventLog;
    /** The run's totals, which this session adds to. */
    totals: RunTotals;
  }) {
    this.cwd = options.cwd;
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

  async prompt(prompt: string): Promise<AgentOutcome> {
    const outcome = await runAgent({
      cwd: this.cwd,
      prompt,
      appendRules: this.appendRules,
      log: this.log,
      resume: this.last?.sessionId,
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
