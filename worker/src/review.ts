import {
  createSdkMcpServer,
  query,
  tool,
} from '@anthropic-ai/claude-agent-sdk';
import { z } from 'zod';
import {
  blockingFindings,
  type ReviewFinding,
  type Ticket,
} from '../../shared/types.ts';
import type { EventLog } from './events.ts';

const MODEL =
  process.env.CLAUDE_REVIEW_MODEL ||
  process.env.CLAUDE_MODEL ||
  'claude-opus-5-5';
const MAX_BUDGET_USD = Number(process.env.MAX_REVIEW_BUDGET_USD || '6');

const REVIEWER_RULES = `You are the code reviewer in Kancode, an autonomous software delivery pipeline. Another agent implemented a kanban ticket on this branch. Its pull request is merged automatically when CI passes, unless you find blocking problems, so you are the last line of defence before production.

How to review:
- Start with \`git diff origin/<base>...HEAD\` and \`git log origin/<base>..HEAD\`, then read the changed files and enough surrounding code to judge them. Read the repository's CLAUDE.md / AGENTS.md for its conventions.
- Check, in this order: does the change do what the ticket asks (including its acceptance criteria)? Correctness bugs and edge cases, broken behaviour elsewhere, security problems (injection, auth, secrets, unsafe input handling), data loss, missing or wrong tests for new logic, and serious convention violations.
- You may run read-only commands (git, tests, linters, type checks). Do NOT edit, create or delete files, and do not commit. Anything you change is discarded.
- Report only real problems you can point to. Do not pad the review with style preferences; do not ask for refactors the ticket did not need.

Severity:
- blocker: wrong or broken behaviour, security issue, data loss, or the ticket is not done.
- major: a real bug in an edge case, missing tests for risky logic, or a clear regression risk.
- minor: worth fixing, but safe to merge.
- nit: cosmetic.

Finish by calling the kancode submit_review tool exactly once. Write the summary and findings in the same language as the ticket. Approve when there are no blocker or major findings.`;

export interface ReviewResult {
  verdict: 'approved' | 'changes_requested';
  summary: string;
  findings: ReviewFinding[];
  costUsd: number;
  turns: number;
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
}): Promise<ReviewResult> {
  const { log } = options;
  let submitted: Omit<ReviewResult, 'costUsd' | 'turns'> | null = null;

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
  };

  const stream = query({
    prompt,
    options: {
      cwd: options.cwd,
      model: MODEL,
      effort: 'high',
      permissionMode: 'bypassPermissions',
      allowDangerouslySkipPermissions: true,
      maxTurns: 80,
      maxBudgetUsd: MAX_BUDGET_USD,
      settingSources: ['project'],
      systemPrompt: {
        type: 'preset',
        preset: 'claude_code',
        append: REVIEWER_RULES,
      },
      mcpServers: { kancode },
      disallowedTools: ['Edit', 'Write', 'NotebookEdit', 'AskUserQuestion'],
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
    }
  }

  const review = submitted as Omit<ReviewResult, 'costUsd' | 'turns'> | null;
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

const SEVERITY_LABEL = {
  blocker: '🔴 Estävä',
  major: '🟠 Merkittävä',
  minor: '🟡 Pieni',
  nit: '⚪ Kosmeettinen',
} as const;

/** Markdown for the PR review and the ticket comment. */
export function reviewMarkdown(
  review: Pick<ReviewResult, 'verdict' | 'summary' | 'findings'>,
  rounds: number,
  blocking: boolean
): string {
  const head = blocking
    ? '### ❌ Kancode-katselmointi: muutoksia tarvitaan'
    : '### ✅ Kancode-katselmointi: hyväksytty';
  const parts = [head, review.summary];
  if (review.findings.length > 0) {
    parts.push(
      review.findings
        .map(f => {
          const where = f.file
            ? ` \`${f.file}${f.line ? `:${f.line}` : ''}\``
            : '';
          const fix = f.suggestion ? `\n  ↳ ${f.suggestion}` : '';
          return `- **${SEVERITY_LABEL[f.severity]}**${where} – ${f.issue}${fix}`;
        })
        .join('\n')
    );
  }
  const notes: string[] = [];
  if (rounds > 1) notes.push(`${rounds} katselmointikierrosta`);
  if (blocking)
    notes.push('automaattinen merge on estetty – tarkista ja mergeä käsin');
  if (notes.length) parts.push(`_${notes.join(' · ')}_`);
  return parts.join('\n\n');
}
