import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { TicketReview } from './types.ts';
import { reviewFixContext } from './reviewFix.ts';

function review(overrides: Partial<TicketReview> = {}): TicketReview {
  return {
    verdict: 'changes_requested',
    summary: 'Toteutus on hyvä, mutta yksi estävä löydös.',
    findings: [],
    rounds: 1,
    blocking: true,
    reviewedSha: 'abc123',
    createdAt: 1,
    ...overrides,
  };
}

test('a blocking review context carries severity, file and line', () => {
  const text = reviewFixContext(
    review({
      findings: [
        {
          severity: 'blocker',
          file: 'src/a.ts',
          line: 12,
          issue: 'Tyhjä lista kaataa.',
          suggestion: 'Palauta tyhjä taulukko.',
        },
      ],
    }),
  );
  assert.match(text, /Estävä/);
  assert.match(text, /src\/a\.ts:12/);
  assert.match(text, /Tyhjä lista kaataa\./);
  assert.match(text, /Palauta tyhjä taulukko\./);
  assert.match(text, /Toteutus on hyvä, mutta yksi estävä löydös\./);
});

test('the first line tells the agent what to fix', () => {
  const firstLine = reviewFixContext(review()).split('\n')[0] ?? '';
  assert.match(firstLine, /korjattava/);
  assert.match(firstLine, /triviaali/);
});

test('an empty suggestion leaves no null in the text', () => {
  const text = reviewFixContext(
    review({
      findings: [
        {
          severity: 'major',
          file: null,
          line: null,
          issue: 'Nimeä selkeämmin.',
          suggestion: null,
        },
      ],
    }),
  );
  assert.doesNotMatch(text, /null/);
  assert.match(text, /Nimeä selkeämmin\./);
});
