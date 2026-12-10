import {
  createSdkMcpServer,
  query,
  tool,
  type HookCallbackMatcher,
  type McpServerConfig,
} from '@anthropic-ai/claude-agent-sdk';
import { z } from 'zod';
import {
  RISK_LEVELS,
  type RiskAssessment,
  type RunPhase,
  type TicketDraft,
} from '../../shared/types.ts';
import { errorMessage } from '../../shared/errors.ts';
import { agentSdkEffort } from '../../shared/ollamaTuning.ts';
import type { Env } from '../../shared/llm.ts';
import type { LlmProvider } from '../../shared/types.ts';
import {
  tokensFromApiUsage,
  totalsFromModelUsage,
  usageFromStreamEvent,
} from '../../shared/tokenUsage.ts';
import type { InFlightMetrics } from './lifecycle.ts';
import type { EventLog } from './events.ts';
import { runAbort } from './ownership.ts';
import { agentEnv } from './childEnv.ts';
import { formatAgentErrors, isImagePath } from './llmRetry.ts';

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
export const blockImageReads: HookCallbackMatcher = {
  matcher: 'Read',
  hooks: [
    async input => {
      if (input.hook_event_name !== 'PreToolUse') return {};
      const path = (input.tool_input as { file_path?: unknown }).file_path;
      if (typeof path !== 'string' || !isImagePath(path)) return {};
      return {
        hookSpecificOutput: {
          hookEventName: 'PreToolUse',
          permissionDecision: 'deny',
          permissionDecisionReason:
            'This local model cannot view images. Do not open image files; use the code, file names and text instead.',
        },
      };
    },
  ],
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
  return `${name.replace(/^mcp__kancode__/, '')}${detail ? `: ${detail.slice(0, 300)}` : ''}`;
}

/** Runs one Agent SDK query in the repository and streams it to the log. */
export async function runAgent(options: {
  cwd: string;
  prompt: string;
  appendRules: string;
  log: EventLog;
  resume?: string | null;
  model: string;
  /** What this conversation may still spend. */
  maxBudgetUsd: number;
  maxTurns: number;
  /** Assess the risk only: no file edits, and a submit_risk tool. */
  assess?: boolean;
  /** The project's own MCP servers, by name. */
  mcpServers?: Record<string, McpServerConfig>;
  /** Streamed token/cost snapshots for the dashboard between result messages. */
  onLiveMetrics?: (metrics: InFlightMetrics) => void;
  llmProvider?: LlmProvider;
}): Promise<AgentOutcome> {
  const { log } = options;
  let question: string | null = null;
  let risk: RiskAssessment | null = null;
  let splitParts: TicketDraft[] | null = null;

  const assessTools = options.assess
    ? [
        tool(
          'submit_risk',
          'Submit the risk assessment and implementation plan. Call exactly once, then stop.',
          {
            level: z.enum(RISK_LEVELS),
            summary: z.string().describe('Two sentences on the risk.'),
            factors: z
              .array(z.string())
              .describe('What decided the level, one point each.'),
            plan: z.string().describe('The implementation plan, markdown.'),
            parts: z
              .array(
                z.object({
                  title: z.string().min(1).max(300),
                  description: z.string().max(20000),
                  priority: z.enum(['low', 'normal', 'high']),
                })
              )
              .min(2)
              .max(8)
              .optional()
              .describe(
                'Optional ordered split into 2–8 parts when one run is too large or scopes are independent. Omit when a single run is enough.'
              ),
          },
          async args => {
            const { parts, ...assessment } = args;
            risk = assessment;
            if (parts?.length) splitParts = parts;
            return {
              content: [
                { type: 'text', text: 'Assessment recorded. Stop now.' },
              ],
            };
          }
        ),
      ]
    : [];

  const kancode = createSdkMcpServer({
    name: 'kancode',
    version: '1.0.0',
    tools: [
      tool(
        'ask_user',
        'Ask the ticket owner a blocking question. The run pauses until they answer; stop working after calling this.',
        {
          question: z
            .string()
            .describe('One concise question, in the language of the ticket.'),
        },
        async args => {
          question = args.question;
          return {
            content: [
              {
                type: 'text',
                text: 'Question sent to the user. Stop now and end your turn with a one-line note; the run resumes when they answer.',
              },
            ],
          };
        }
      ),
      tool(
        'report_progress',
        'Report which phase you are in so the user sees progress on the kanban board.',
        {
          phase: z.enum(['planning', 'implementing', 'verifying']),
          note: z
            .string()
            .describe('One short sentence about what you are doing.'),
        },
        async args => {
          await log.progress(args.phase as RunPhase, args.note);
          return { content: [{ type: 'text', text: 'ok' }] };
        }
      ),
      ...assessTools,
    ],
  });

  const outcome: AgentOutcome = {
    summary: '',
    question: null,
    costUsd: 0,
    turns: 0,
    inputTokens: 0,
    outputTokens: 0,
    sessionId: null,
    isError: false,
    risk: null,
    splitParts: null,
  };

  let mainAssistantFrames = 0;
  let streamInputTokens = 0;
  let streamOutputTokens = 0;
  const captureStreamUsage = options.llmProvider === 'ollama';
  const provider = options.llmProvider ?? 'anthropic';
  const effort = agentSdkEffort(
    provider,
    options.assess ? 'assess' : 'implement',
    process.env as Env
  );

  const stream = query({
    prompt: options.prompt,
    options: {
      cwd: options.cwd,
      model: options.model,
      effort,
      permissionMode: 'bypassPermissions',
      allowDangerouslySkipPermissions: true,
      // The agent runs untrusted input with every tool allowed.
      env: agentEnv(process.env),
      maxTurns: options.maxTurns,
      maxBudgetUsd: options.maxBudgetUsd,
      settingSources: ['project'],
      systemPrompt: {
        type: 'preset',
        preset: 'claude_code',
        append: agentRules(provider, options.appendRules),
      },
      mcpServers: { ...options.mcpServers, kancode },
      disallowedTools: options.assess
        ? ['AskUserQuestion', 'Edit', 'Write', 'NotebookEdit', 'Bash']
        : ['AskUserQuestion'],
      ...(provider === 'ollama'
        ? { hooks: { PreToolUse: [blockImageReads] } }
        : {}),
      ...(options.resume ? { resume: options.resume } : {}),
      abortController: runAbort,
      ...(captureStreamUsage ? { includePartialMessages: true } : {}),
    },
  });

  // The SDK throws "Claude Code returned an error result" when llama-server
  // rejects a tool call, after the session id is already known. Returning
  // that as an outcome lets the run retry the same conversation instead of
  // failing the ticket.
  try {
    for await (const message of stream) {
      if (message.type === 'system' && message.subtype === 'init') {
        outcome.sessionId = message.session_id;
      } else if (
        message.type === 'assistant' &&
        message.parent_tool_use_id === null
      ) {
        mainAssistantFrames += 1;
        for (const block of message.message.content) {
          if (block.type === 'text') log.add('text', block.text);
          if (block.type === 'tool_use') {
            log.add(
              'tool',
              describeTool(block.name, block.input as Record<string, unknown>)
            );
          }
        }
        const streamUsage = tokensFromApiUsage(message.message.usage);
        if (streamUsage.inputTokens)
          streamInputTokens = streamUsage.inputTokens;
        if (streamUsage.outputTokens) {
          streamOutputTokens = streamUsage.outputTokens;
        }
        options.onLiveMetrics?.({
          turns: mainAssistantFrames,
          inputTokens: streamInputTokens || streamUsage.inputTokens,
          outputTokens: streamOutputTokens || streamUsage.outputTokens,
        });
      } else if (message.type === 'stream_event' && captureStreamUsage) {
        const slice = usageFromStreamEvent(message.event);
        if (message.event.type === 'message_start' && slice.inputTokens) {
          streamInputTokens = slice.inputTokens;
        }
        if (slice.outputTokens) {
          streamOutputTokens = slice.outputTokens;
        }
        if (slice.inputTokens || slice.outputTokens) {
          options.onLiveMetrics?.({
            turns: mainAssistantFrames,
            inputTokens: streamInputTokens,
            outputTokens: streamOutputTokens,
          });
        }
      } else if (message.type === 'result') {
        outcome.costUsd = message.total_cost_usd;
        outcome.turns = message.num_turns;
        const tokens = totalsFromModelUsage(message.modelUsage);
        outcome.inputTokens = tokens.inputTokens;
        outcome.outputTokens = tokens.outputTokens;
        options.onLiveMetrics?.({
          inputTokens: tokens.inputTokens,
          outputTokens: tokens.outputTokens,
          turns: message.num_turns,
          costUsd: message.total_cost_usd,
        });
        const errText = formatAgentErrors(
          'errors' in message ? message.errors : undefined
        );
        if (message.subtype === 'success') {
          outcome.summary = message.result;
          outcome.isError = Boolean(message.is_error);
          if (outcome.isError && !outcome.summary) outcome.summary = errText;
        } else {
          outcome.isError = true;
          outcome.summary = errText || message.subtype;
        }
        log.add(
          outcome.isError ? 'error' : 'result',
          outcome.isError
            ? (outcome.summary || `Agentti pysähtyi: ${message.subtype}`).slice(
                0,
                500
              )
            : 'Agentti valmis.'
        );
      }
    }
  } catch (error) {
    const detail = errorMessage(error);
    const logged = outcome.isError;
    outcome.isError = true;
    if (!outcome.summary) outcome.summary = detail;
    if (!logged) log.add('error', (outcome.summary || detail).slice(0, 500));
  }
  outcome.question = question;
  outcome.risk = risk;
  outcome.splitParts = splitParts;
  return outcome;
}
