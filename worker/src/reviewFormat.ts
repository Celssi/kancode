import type { ReviewFinding } from '../../shared/types.ts';

const SEVERITY_LABEL = {
  blocker: '🔴 Estävä',
  major: '🟠 Merkittävä',
  minor: '🟡 Pieni',
  nit: '⚪ Kosmeettinen',
} as const;

/** Markdown for the PR review and the ticket comment. */
export function reviewMarkdown(
  review: { summary: string; findings: ReviewFinding[] },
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
