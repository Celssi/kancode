import {
  RISK_LEVELS,
  type RiskAssessment,
  type RunPhase,
  type TicketDraft,
} from '../../shared/types.ts';
import type { LlmProvider } from '../../shared/types.ts';
import type { InFlightMetrics } from './lifecycle.ts';
import type { EventLog } from './events.ts';
import type { McpServerConfig } from './mcpConfig.ts';
import { runAgentLoop, type LoopTool } from './agentLoop.ts';
import { isImagePath } from './llmRetry.ts';

export type { McpServerConfig } from './mcpConfig.ts';

export const AGENT_RULES = `You are running inside Kancode, an autonomous software delivery pipeline. You are implementing one kanban ticket in a fresh clone of the repository, on a dedicated branch, with no human watching in real time.

How to work:
- Read the repository's CLAUDE.md / AGENTS.md / README and existing code first, and follow the project's conventions.
- Plan briefly, then implement the ticket completely. Prefer small, focused changes; do not refactor unrelated code.
- Add or update tests where the project has tests. Run the project's build, lint and tests yourself and fix what fails before finishing.
- Use the kancode report_progress tool when you move between planning, implementing and verifying.
- Do NOT commit, push, create branches or open pull requests. Kancode commits and pushes your working tree and opens the PR after you finish.
- Never print or write secrets. Do not modify CI configuration unless the ticket asks for it.
- If the ticket is genuinely ambiguous in a way that blocks a correct implementation, call the kancode ask_user tool with one concise question, then stop. Do not ask about things you can decide sensibly yourself.

When you finish, your final message becomes the pull request description: write it in the same language as the ticket, in markdown, with a short summary of what changed and why, and how it was verified.`;

/**
 * Local text-only models answer an image with a 500 and the conversation stays
 * broken, so Read on an image file is refused before it reaches the model.
 */
export const blockImageReads = {
  matcher: 'Read',
};

/**
 * Local runs: Kancode's own verify runs the full suite, so keep runs short.
 * Bash arguments must stay short: llama-server drops the turn when a tool
 * call's JSON is cut off, which long heredocs do.
 */
export const LOCAL_AGENT_NOTE = `Kancode runs the project's full checks after you finish and sends you any failures to fix. While working, run only fast, targeted checks for what you changed (a single test file, a type check), not the whole build and test suite.

Write and edit files with the Write and Edit tools. Use Bash only for a short command: one line, no embedded source. Do not put file contents in a shell command (no heredocs, no cat or tee into a file, no python -c or node -e that contains the file). A long Bash argument is cut off and the turn fails.`;

/** The implementer's system prompt suffix for the provider. Pure. */
export function agentRules(provider: LlmProvider, appendRules: string): string {
  const local = provider === 'ollama' ? `\n\n${LOCAL_AGENT_NOTE}` : '';
  return `${AGENT_RULES}${local}\n\n${appendRules}`.trim();
}

export interface AgentOutcome {
  summary: string;
  question: string | null;
  costUsd: number;
  turns: number;
  inputTokens: number;
  outputTokens: number;
  sessionId: string | null;
  isError: boolean;
  /** Set when an assessing run submitted its risk assessment. */
  risk: RiskAssessment | null;
  /** Ordered parts when the agent recommends splitting the parent ticket. */
  splitParts: TicketDraft[] | null;
}

function describeTool(name: string, input: Record<string, unknown>): string {
  const pick = (key: string) =>
    typeof input[key] === 'string' ? (input[key] as string) : '';
  const detail =
    pick('command') ||
    pick('file_path') ||
    pick('pattern') ||
    pick('description') ||
    pick('url') ||
    pick('question') ||
    '';
  return `${name.replace(/^kancode__/, '')}${detail ? `: ${detail.slice(0, 300)}` : ''}`;
}

function kancodeTools(state: {
  question: { value: string | null };
  risk: { value: RiskAssessment | null };
  splitParts: { value: TicketDraft[] | null };
  log: EventLog;
  assess?: boolean;
}): LoopTool[] {
  const tools: LoopTool[] = [
    {
      spec: {
        name: 'kancode__ask_user',
        description:
          'Ask the ticket owner a blocking question. The run pauses until they answer; stop working after calling this.',
        parameters: {
          type: 'object',
          properties: {
            question: {
              type: 'string',
              description:
                'One concise question, in the language of the ticket.',
            },
          },
          required: ['question'],
        },
      },
      run: async args => {
        state.question.value = String(args.question ?? '');
        return 'Question sent to the user. Stop now and end your turn with a one-line note; the run resumes when they answer.';
      },
    },
    {
      spec: {
        name: 'kancode__report_progress',
        description:
          'Report which phase you are in so the user sees progress on the kanban board.',
        parameters: {
          type: 'object',
          properties: {
            phase: {
              type: 'string',
              enum: ['planning', 'implementing', 'verifying'],
            },
            note: { type: 'string' },
          },
          required: ['phase', 'note'],
        },
      },
      run: async args => {
        await state.log.progress(
          String(args.phase) as RunPhase,
          String(args.note ?? '')
        );
        return 'ok';
      },
    },
  ];

  if (state.assess) {
    tools.push({
      spec: {
        name: 'kancode__submit_risk',
        description:
          'Submit the risk assessment and implementation plan. Call exactly once, then stop.',
        parameters: {
          type: 'object',
          properties: {
            level: { type: 'string', enum: [...RISK_LEVELS] },
            summary: { type: 'string' },
            factors: { type: 'array', items: { type: 'string' } },
            plan: { type: 'string' },
            parts: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  title: { type: 'string' },
                  description: { type: 'string' },
                  priority: { type: 'string', enum: ['low', 'normal', 'high'] },
                },
              },
            },
          },
          required: ['level', 'summary', 'factors', 'plan'],
        },
      },
      run: async args => {
        const level = RISK_LEVELS.includes(
          args.level as (typeof RISK_LEVELS)[number]
        )
          ? (args.level as RiskAssessment['level'])
          : 'medium';
        state.risk.value = {
          level,
          summary: String(args.summary ?? ''),
          factors: Array.isArray(args.factors)
            ? args.factors.map(item => String(item))
            : [],
          plan: String(args.plan ?? ''),
        };
        if (Array.isArray(args.parts) && args.parts.length >= 2) {
          state.splitParts.value = args.parts.slice(0, 8).map(part => {
            const row = part as Record<string, unknown>;
            const priority = row.priority;
            return {
              title: String(row.title ?? '').slice(0, 300),
              description: String(row.description ?? '').slice(0, 20000),
              priority:
                priority === 'low' || priority === 'high' ? priority : 'normal',
            };
          });
        }
        return 'Assessment recorded. Stop now.';
      },
    });
  }
  return tools;
}

/** Runs one coding-agent conversation in the repository and streams it to the log. */
export async function runAgent(options: {
  cwd: string;
  prompt: string;
  appendRules: string;
  log: EventLog;
  resume?: string | null;
  model: string;
  maxBudgetUsd: number;
  maxTurns: number;
  assess?: boolean;
  mcpServers?: Record<string, McpServerConfig>;
  onLiveMetrics?: (metrics: InFlightMetrics) => void;
  llmProvider?: LlmProvider;
}): Promise<AgentOutcome> {
  const { log } = options;
  const state = {
    question: { value: null as string | null },
    risk: { value: null as RiskAssessment | null },
    splitParts: { value: null as TicketDraft[] | null },
    log,
    assess: options.assess,
  };
  const provider = options.llmProvider ?? 'gemini';
  const result = await runAgentLoop({
    cwd: options.cwd,
    prompt: options.prompt,
    system: agentRules(provider, options.appendRules),
    model: options.model,
    provider,
    maxTurns: options.maxTurns,
    remainingBudgetUsd: options.maxBudgetUsd,
    resume: options.resume,
    extraTools: kancodeTools(state),
    mcpServers: options.mcpServers,
    allowWrite: !options.assess,
    allowBash: !options.assess,
    onText: text => log.add('text', text),
    onTool: (name, args) => {
      if (
        name === 'Read' &&
        typeof args.file_path === 'string' &&
        isImagePath(args.file_path) &&
        provider === 'ollama'
      ) {
        log.add('tool', 'Read: image skipped');
        return;
      }
      log.add('tool', describeTool(name, args));
    },
  });
  options.onLiveMetrics?.({
    turns: result.turns,
    inputTokens: result.inputTokens,
    outputTokens: result.outputTokens,
    costUsd: result.costUsd,
  });
  log.add(
    result.isError ? 'error' : 'result',
    result.isError
      ? (result.text || 'Agentti pysähtyi.').slice(0, 500)
      : 'Agentti valmis.'
  );
  return {
    summary: result.text,
    question: state.question.value,
    costUsd: result.costUsd,
    turns: result.turns,
    inputTokens: result.inputTokens,
    outputTokens: result.outputTokens,
    sessionId: result.sessionId,
    isError: result.isError,
    risk: state.risk.value,
    splitParts: state.splitParts.value,
  };
}
