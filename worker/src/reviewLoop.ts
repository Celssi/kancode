import { errorMessage } from '../../shared/errors.ts';
import {
  MAX_REVIEW_FIX_ROUNDS,
  blockingFindings,
  type Project,
  type Ticket,
  type TicketReview,
} from '../../shared/types.ts';
import type { Env } from '../../shared/llm.ts';
import { reviewFixRounds } from '../../shared/ollamaTuning.ts';
import { verify } from './checks.ts';
import type { EventLog } from './events.ts';
import { fixReviewPrompt } from './prompt.ts';
import type { RepoSession } from './repo.ts';
import { reviewChanges } from './review.ts';
import { reviewMarkdown } from './reviewFormat.ts';
import type { AgentSession } from './session.ts';

/**
 * A fresh read-only agent reviews the diff; the implementer fixes blocker
 * and major findings, up to MAX_REVIEW_FIX_ROUNDS times (fewer on Ollama,
 * see reviewFixRounds). Returns the last
 * review (null when the reviewer failed) and its markdown.
 */
export async function reviewLoop(options: {
  project: Project;
  ticket: Ticket;
  repo: RepoSession;
  session: AgentSession;
  log: EventLog;
}): Promise<{ review: TicketReview | null; reviewText: string }> {
  const { project, ticket, repo, session, log } = options;
  const provider = session.limits.llm.provider;
  const fixRounds = reviewFixRounds(
    provider,
    MAX_REVIEW_FIX_ROUNDS,
    process.env as Env
  );
  let review: TicketReview | null = null;
  let reviewText = '';
  for (let round = 1; round <= fixRounds + 1; round++) {
    await log.phase('reviewing', `Katselmoidaan muutokset (kierros ${round})`);
    // Each round reviews the previous round's fixes.
    // react-doctor-disable-next-line react-doctor/async-await-in-loop
    const result = await reviewChanges({
      cwd: repo.dir,
      ticket,
      baseBranch: project.defaultBranch,
      round,
      log,
      model: session.limits.reviewModel,
      remainingBudgetUsd: session.remainingBudgetUsd,
      llmProvider: session.limits.llm.provider,
    }).catch(error => {
      // A failed review does not block the PR; it just goes out unreviewed.
      log.add(
        'error',
        `Katselmointi epäonnistui: ${errorMessage(error).slice(0, 500)}`
      );
      return null;
    });
    // The reviewer may not change the tree; drop anything it left behind.
    await repo.discardChanges();
    if (!result) break;
    session.addCost(
      result.costUsd,
      result.turns,
      result.inputTokens,
      result.outputTokens
    );
    const blocking = blockingFindings(result.findings);
    review = {
      verdict: result.verdict,
      summary: result.summary,
      findings: result.findings,
      rounds: round,
      blocking: blocking.length > 0,
      reviewedSha: await repo.headSha(),
      createdAt: Date.now(),
    };
    reviewText = reviewMarkdown(result, round, blocking.length > 0);
    if (blocking.length > 0) {
      log.add('error', `Katselmointi: ${blocking.length} korjattavaa löydöstä`);
    } else {
      const notes = result.findings.length
        ? ` (${result.findings.length} pientä huomiota)`
        : '';
      log.add('status', `Katselmointi hyväksyi muutokset${notes}`);
    }
    if (blocking.length === 0 || round > fixRounds) break;

    await session.prompt(fixReviewPrompt(reviewText));
    await verify({
      project,
      ticket,
      repo,
      session,
      log,
      failedFirst: provider === 'ollama',
    });
    await repo.commitAll(
      `Address review: ${ticket.title}\n\nKancode ticket ${ticket.id}`
    );
  }
  return { review, reviewText };
}
