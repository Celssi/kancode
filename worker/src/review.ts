import { setTimeout as sleep } from 'node:timers/promises';
import {
  createSdkMcpServer,
  query,
  tool,
} from '@anthropic-ai/claude-agent-sdk';
import { z } from 'zod';
import type { Env } from '../../shared/llm.ts';
import {
  agentSdkEffort,
  ollamaPromptAttempts,
} from '../../shared/ollamaTuning.ts';
import {
  blockingFindings,
  type LlmProvider,
  type ReviewFinding,
  type Ticket,
} from '../../shared/types.ts';
import { totalsFromModelUsage } from '../../shared/tokenUsage.ts';
import type { EventLog } from './events.ts';
import { runAbort } from './ownership.ts';
import { formatAgentErrors, isRetryableOllamaError } from './llmRetry.ts';
import { blockImageReads } from './agent.ts';

const MAX_BUDGET_USD = Number(process.env.MAX_REVIEW_BUDGET_USD || '6');

const REVIEWER_RULES = `You are the code reviewer in Kancode, an autonomous software delivery pipeline. Another agent implemented a kanban ticket on this branch. Its pull request is merged automatically when CI passes, unless you find blocking problems, so you are the last line of defence before production.

How to review:
- Start with \`git diff origin/<base>...HEAD\` and \`git log origin/<base>..HEAD\`, then read the changed files and enough surrounding code to judge them. Read the repository's CLAUDE.md / AGENTS.md for its conventions.
- Check, in this order: does the change do what the ticket asks (including its acceptance criteria)? Correctness bugs and edge cases, broken behaviour elsewhere, security problems (injection, auth, secrets, unsafe input handling), data loss, missing or wrong tests for new logic, tests weakened, deleted or skipped to force a green result (\`.skip\`, \`.only\`, \`xit\`, \`xdescribe\`, \`eslint-disable\`, \`oxlint-disable\`, \`@ts-ignore\`, or \`@ts-expect-error\` without a real reason), and serious convention violations.
- You may run read-only commands (git, tests, linters, type checks). Do NOT edit, create or delete files, and do not commit. Anything you change is discarded.
- Report only real problems you can point to. Do not pad the review with style preferences; do not ask for refactors the ticket did not need.

Severity:
- blocker: wrong or broken behaviour, security issue, data loss, the ticket is not done, or tests or checks were weakened, skipped or suppressed instead of fixing the cause.
- major: a real bug in an edge case, missing tests for risky logic, or a clear regression risk.
- minor: worth fixing, but safe to merge.
- nit: cosmetic.

Finish by calling the kancode submit_review tool exactly once. Write the summary and findings in the same language as the ticket. Approve when there are no blocker or major findings.`;

/** Local runs: the checks already passed and every rerun is slow. */
export const LOCAL_REVIEWER_NOTE = `Kancode ran the project's checks on this commit right before this review and they passed. Do not run tests, builds, linters or type checks again; review by reading the diff and the code.`;

/** The reviewer's system prompt suffix for the provider. Pure. */
export function reviewerRules(provider: LlmProvider): string {
  return provider === 'ollama'
    ? `${REVIEWER_RULES}\n\n${LOCAL_REVIEWER_NOTE}`
    : REVIEWER_RULES;
}

export interface ReviewResult {
  verdict: 'approved' | 'changes_requested';
  summary: string;
  findings: ReviewFinding[];
  costUsd: number;
  turns: number;
  inputTokens: number;
  outputTokens: number;
}

const FindingSchema = {
  severity: z.enum(['blocker', 'major', 'minor', 'nit']),
  file: z
    .string()
    .nullable()
    .describe('Path relative to the repository root, if any.'),
  line: z
    .number()
    .int()
    .nullable()
    .describe('Line in the new version of the file, if any.'),
  issue: z.string().describe('What is wrong and why it matters.'),
  suggestion: z.string().nullable().describe('How to fix it, briefly.'),
};

/** Reviews the branch against its base with a fresh, read-only agent. */
export async function reviewChanges(options: {
  cwd: string;
  ticket: Ticket;
  baseBranch: string;
  round: number;
  log: EventLog;
  model: string;
  /** What the run may still spend; the review stays within it. */
  remainingBudgetUsd: number;
  llmProvider?: LlmProvider;
}): Promise<ReviewResult> {
  const provider = options.llmProvider ?? 'anthropic';
  const env = process.env as Env;
  const attempts =
    provider === 'ollama' ? Math.min(3, ollamaPromptAttempts(env)) : 1;
  let lastError: Error | null = null;
  for (let attempt = 1; attempt <= attempts; attempt++) {
    try {
      return await reviewChangesOnce({ ...options, llmProvider: provider });
    } catch (error) {
      lastError = error instanceof Error ? error : new Error(String(error));
      if (
        attempt === attempts ||
        provider !== 'ollama' ||
        !isRetryableOllamaError(lastError.message)
      ) {
        throw lastError;
      }
      options.log.add(
        'status',
        `Katselmointi katkesi Ollama-virheeseen, uusi yritys ${attempt + 1}/${attempts}…`
      );
      await sleep(3000 * attempt);
    }
  }
  throw lastError ?? new Error('Katselmointi epäonnistui.');
}

async function reviewChangesOnce(options: {
  cwd: string;
  ticket: Ticket;
  baseBranch: string;
  round: number;
  log: EventLog;
  model: string;
  remainingBudgetUsd: number;
  llmProvider: LlmProvider;
}): Promise<ReviewResult> {
  const { log } = options;
  let submitted: Omit<
    ReviewResult,
    'costUsd' | 'turns' | 'inputTokens' | 'outputTokens'
  > | null = null;

  const kancode = createSdkMcpServer({
    name: 'kancode',
    version: '1.0.0',
    tools: [
      tool(
        'submit_review',
        'Submit the review result. Call exactly once, at the end.',
        {
          verdict: z.enum(['approved', 'changes_requested']),
          summary: z
            .string()
            .describe(
              '2–5 sentences: what the change does and your overall assessment.'
            ),
          findings: z.array(z.object(FindingSchema)),
        },
        async args => {
          submitted = {
            verdict: args.verdict,
            summary: args.summary,
            findings: args.findings,
          };
          return {
            content: [{ type: 'text', text: 'Review recorded. You are done.' }],
          };
        }
      ),
    ],
  });

  const prompt = [
    `# Ticket under review: ${options.ticket.title}`,
    options.ticket.description || '(no description)',
    `Base branch: origin/${options.baseBranch}. The implementation is committed on the current branch (HEAD).`,
    options.round > 1
      ? `This is review round ${options.round}: the implementer has addressed your earlier findings. Review the whole diff again, and confirm whether those findings are fixed.`
      : '',
  ]
    .filter(Boolean)
    .join('\n\n');

  const result: ReviewResult = {
    verdict: 'approved',
    summary: '',
    findings: [],
    costUsd: 0,
    turns: 0,
    inputTokens: 0,
    outputTokens: 0,
  };

  const stream = query({
    prompt,
    options: {
      cwd: options.cwd,
      model: options.model,
      effort: agentSdkEffort(options.llmProvider, 'review', process.env as Env),
      permissionMode: 'bypassPermissions',
      allowDangerouslySkipPermissions: true,
      maxTurns: 80,
      maxBudgetUsd: Math.min(MAX_BUDGET_USD, options.remainingBudgetUsd),
      settingSources: ['project'],
      systemPrompt: {
        type: 'preset',
        preset: 'claude_code',
        append: reviewerRules(options.llmProvider),
      },
      mcpServers: { kancode },
      abortController: runAbort,
      disallowedTools: ['Edit', 'Write', 'NotebookEdit', 'AskUserQuestion'],
      ...(options.llmProvider === 'ollama'
        ? {
            includePartialMessages: true,
            hooks: { PreToolUse: [blockImageReads] },
          }
        : {}),
    },
  });

  for await (const message of stream) {
    if (message.type === 'assistant' && message.parent_tool_use_id === null) {
      for (const block of message.message.content) {
        if (block.type === 'tool_use') {
          const input = block.input as Record<string, unknown>;
          const detail =
            typeof input.command === 'string'
              ? input.command
              : typeof input.file_path === 'string'
                ? input.file_path
                : '';
          log.add(
            'tool',
            `katselmointi › ${block.name.replace(/^mcp__kancode__/, '')}${detail ? `: ${detail.slice(0, 200)}` : ''}`
          );
        }
      }
    } else if (message.type === 'result') {
      result.costUsd = message.total_cost_usd;
      result.turns = message.num_turns;
      const tokens = totalsFromModelUsage(message.modelUsage);
      result.inputTokens = tokens.inputTokens;
      result.outputTokens = tokens.outputTokens;
      if (message.subtype !== 'success') {
        const errText = formatAgentErrors(
          'errors' in message ? message.errors : undefined
        );
        throw new Error(errText || message.subtype);
      }
    }
  }

  const review = submitted as Omit<
    ReviewResult,
    'costUsd' | 'turns' | 'inputTokens' | 'outputTokens'
  > | null;
  if (!review) {
    throw new Error('Katselmoija ei palauttanut tulosta.');
  }
  // The verdict follows the findings, whatever the reviewer called it.
  const blocking = blockingFindings(review.findings).length > 0;
  return {
    ...result,
    summary: review.summary,
    findings: review.findings,
    verdict: blocking ? 'changes_requested' : 'approved',
  };
}
