import { setTimeout as sleep } from 'node:timers/promises';
import {
  blockingFindings,
  type LlmProvider,
  type ReviewFinding,
  type Ticket,
} from '../../shared/types.ts';
import { ollamaPromptAttempts } from '../../shared/ollamaTuning.ts';
import type { Env } from '../../shared/llm.ts';
import type { EventLog } from './events.ts';
import { isRetryableGeminiError, isRetryableOllamaError } from './llmRetry.ts';
import { runAgentLoop, type LoopTool } from './agentLoop.ts';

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

function asFinding(raw: unknown): ReviewFinding | null {
  if (!raw || typeof raw !== 'object') return null;
  const row = raw as Record<string, unknown>;
  const severity = row.severity;
  if (
    severity !== 'blocker' &&
    severity !== 'major' &&
    severity !== 'minor' &&
    severity !== 'nit'
  ) {
    return null;
  }
  return {
    severity,
    file: typeof row.file === 'string' ? row.file : null,
    line: typeof row.line === 'number' ? row.line : null,
    issue: String(row.issue ?? ''),
    suggestion: typeof row.suggestion === 'string' ? row.suggestion : null,
  };
}

/** Reviews the branch against its base with a fresh, read-only agent. */
export async function reviewChanges(options: {
  cwd: string;
  ticket: Ticket;
  baseBranch: string;
  round: number;
  log: EventLog;
  model: string;
  remainingBudgetUsd: number;
  llmProvider?: LlmProvider;
}): Promise<ReviewResult> {
  const provider = options.llmProvider ?? 'gemini';
  const env = process.env as Env;
  const attempts =
    provider === 'ollama' ? Math.min(3, ollamaPromptAttempts(env)) : 2;
  let lastError: Error | null = null;
  for (let attempt = 1; attempt <= attempts; attempt++) {
    try {
      return await reviewChangesOnce({ ...options, llmProvider: provider });
    } catch (error) {
      lastError = error instanceof Error ? error : new Error(String(error));
      const retryable =
        provider === 'ollama'
          ? isRetryableOllamaError(lastError.message)
          : isRetryableGeminiError(lastError.message);
      if (attempt === attempts || !retryable) {
        throw lastError;
      }
      options.log.add(
        'status',
        provider === 'ollama'
          ? `Katselmointi katkesi Ollama-virheeseen, uusi yritys ${attempt + 1}/${attempts}…`
          : `Katselmointi katkesi Gemini-virheeseen, uusi yritys ${attempt + 1}/${attempts}…`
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

  const submit: LoopTool = {
    spec: {
      name: 'kancode__submit_review',
      description: 'Submit the review result. Call exactly once, at the end.',
      parameters: {
        type: 'object',
        properties: {
          verdict: { type: 'string', enum: ['approved', 'changes_requested'] },
          summary: { type: 'string' },
          findings: { type: 'array', items: { type: 'object' } },
        },
        required: ['verdict', 'summary', 'findings'],
      },
    },
    run: async args => {
      submitted = {
        verdict:
          args.verdict === 'changes_requested'
            ? 'changes_requested'
            : 'approved',
        summary: String(args.summary ?? ''),
        findings: Array.isArray(args.findings)
          ? args.findings.flatMap(item => {
              const finding = asFinding(item);
              return finding ? [finding] : [];
            })
          : [],
      };
      return 'Review recorded. You are done.';
    },
  };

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

  const loop = await runAgentLoop({
    cwd: options.cwd,
    prompt,
    system: reviewerRules(options.llmProvider),
    model: options.model,
    provider: options.llmProvider,
    maxTurns: 80,
    remainingBudgetUsd: options.remainingBudgetUsd,
    extraTools: [submit],
    allowWrite: false,
    allowBash: true,
    onTool: (name, args) => {
      const detail =
        typeof args.command === 'string'
          ? args.command
          : typeof args.file_path === 'string'
            ? args.file_path
            : '';
      log.add(
        'tool',
        `katselmointi › ${name.replace(/^kancode__/, '')}${detail ? `: ${detail.slice(0, 200)}` : ''}`
      );
    },
  });

  if (loop.isError) throw new Error(loop.text || 'Katselmointi epäonnistui.');
  const review = submitted as Omit<
    ReviewResult,
    'costUsd' | 'turns' | 'inputTokens' | 'outputTokens'
  > | null;
  if (!review) {
    throw new Error('Katselmoija ei palauttanut tulosta.');
  }
  const blocking = blockingFindings(review.findings).length > 0;
  return {
    verdict: blocking ? 'changes_requested' : 'approved',
    summary: review.summary,
    findings: review.findings,
    costUsd: loop.costUsd,
    turns: loop.turns,
    inputTokens: loop.inputTokens,
    outputTokens: loop.outputTokens,
  };
}
