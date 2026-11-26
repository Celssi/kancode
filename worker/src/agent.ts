import {
  createSdkMcpServer,
  query,
  tool,
} from '@anthropic-ai/claude-agent-sdk';
import { z } from 'zod';
import type { RunPhase } from '../../shared/types.ts';
import type { EventLog } from './events.ts';

const MODEL = process.env.CLAUDE_MODEL || 'claude-opus-5-5';
const MAX_BUDGET_USD = Number(process.env.MAX_RUN_BUDGET_USD || '20');
const MAX_TURNS = Number(process.env.MAX_RUN_TURNS || '250');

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

export interface AgentOutcome {
  summary: string;
  question: string | null;
  costUsd: number;
  turns: number;
  sessionId: string | null;
  isError: boolean;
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
}): Promise<AgentOutcome> {
  const { log } = options;
  let question: string | null = null;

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
    ],
  });

  const outcome: AgentOutcome = {
    summary: '',
    question: null,
    costUsd: 0,
    turns: 0,
    sessionId: null,
    isError: false,
  };

  const stream = query({
    prompt: options.prompt,
    options: {
      cwd: options.cwd,
      model: MODEL,
      effort: 'high',
      permissionMode: 'bypassPermissions',
      allowDangerouslySkipPermissions: true,
      maxTurns: MAX_TURNS,
      maxBudgetUsd: MAX_BUDGET_USD,
      settingSources: ['project'],
      systemPrompt: {
        type: 'preset',
        preset: 'claude_code',
        append: `${AGENT_RULES}\n\n${options.appendRules}`.trim(),
      },
      mcpServers: { kancode },
      disallowedTools: ['AskUserQuestion'],
      ...(options.resume ? { resume: options.resume } : {}),
    },
  });

  for await (const message of stream) {
    if (message.type === 'system' && message.subtype === 'init') {
      outcome.sessionId = message.session_id;
    } else if (
      message.type === 'assistant' &&
      message.parent_tool_use_id === null
    ) {
      for (const block of message.message.content) {
        if (block.type === 'text') log.add('text', block.text);
        if (block.type === 'tool_use') {
          log.add(
            'tool',
            describeTool(block.name, block.input as Record<string, unknown>)
          );
        }
      }
    } else if (message.type === 'result') {
      outcome.costUsd = message.total_cost_usd;
      outcome.turns = message.num_turns;
      outcome.isError = message.subtype !== 'success' || message.is_error;
      if (message.subtype === 'success') outcome.summary = message.result;
      log.add(
        outcome.isError ? 'error' : 'result',
        outcome.isError
          ? `Agentti pysähtyi: ${message.subtype}`
          : 'Agentti valmis.'
      );
    }
  }
  outcome.question = question;
  return outcome;
}
