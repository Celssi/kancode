import type { Octokit } from '@octokit/rest';

export interface InlineComment {
  path: string;
  line: number | null;
  body: string;
}

export interface ReviewFeedback {
  author: string;
  /** The review's or comment's own text; may be empty for inline-only reviews. */
  body: string;
  /** Comments on lines of the diff (reviews only). */
  comments: InlineComment[];
}

/** Whether the feedback has anything for the agent to act on. Pure. */
export function hasFeedback(feedback: ReviewFeedback): boolean {
  return (
    feedback.body.trim() !== '' ||
    feedback.comments.some(c => c.body.trim() !== '')
  );
}

/** The feedback as context for the agent's run. Pure. */
export function formatReviewFeedback(feedback: ReviewFeedback): string {
  const parts = [`Reviewer: ${feedback.author}`];
  if (feedback.body.trim()) parts.push(feedback.body.trim());
  const inline = feedback.comments.filter(c => c.body.trim());
  if (inline.length > 0) {
    parts.push(
      `Comments on the diff:\n\n${inline
        .map(
          c =>
            `- \`${c.path}${c.line === null ? '' : `:${c.line}`}\`: ${c.body.trim()}`
        )
        .join('\n')}`
    );
  }
  return parts.join('\n\n');
}

/** A submitted review's inline comments, read from GitHub. */
export async function reviewComments(
  octokit: Octokit,
  owner: string,
  repo: string,
  pullNumber: number,
  reviewId: number
): Promise<InlineComment[]> {
  const { data } = await octokit.pulls.listCommentsForReview({
    owner,
    repo,
    pull_number: pullNumber,
    review_id: reviewId,
    per_page: 100,
  });
  return data.map(c => ({
    path: c.path,
    line: c.line ?? c.original_line ?? null,
    body: c.body,
  }));
}
