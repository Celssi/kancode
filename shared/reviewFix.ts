import type { ReviewSeverity, TicketReview } from './types.ts';

const SEVERITY_LABEL: Record<ReviewSeverity, string> = {
  blocker: 'Estävä',
  major: 'Merkittävä',
  minor: 'Pieni',
  nit: 'Kosmeettinen',
};

/**
 * The review as Finnish context for an `address_review` run. The first line
 * tells the agent what to fix; then the summary and every finding with its
 * severity, location, issue and suggestion. Pure.
 */
export function reviewFixContext(review: TicketReview): string {
  const parts: string[] = [
    'Korjaa katselmoinnin löydökset samalta haaralta. Estävät ja merkittävät löydökset on korjattava; pieniä ja kosmeettisia löydöksiä vain, jos muutos on triviaali.',
  ];
  const summary = review.summary.trim();
  if (summary) parts.push(`Katselmoinnin yhteenveto:\n${summary}`);
  const findings = review.findings
    .filter(f => f.issue.trim())
    .map(f => {
      const location =
        f.file === null
          ? ''
          : `${f.file}${f.line === null ? '' : `:${f.line}`}`;
      const head = `- ${SEVERITY_LABEL[f.severity]}${location ? ` (${location})` : ''}: ${f.issue.trim()}`;
      const suggestion = f.suggestion?.trim();
      return suggestion ? `${head}\n  Ehdotus: ${suggestion}` : head;
    });
  if (findings.length > 0) parts.push(findings.join('\n'));
  return parts.join('\n\n');
}
