import { test } from 'node:test';
import assert from 'node:assert/strict';
import { formatReviewFeedback, hasFeedback } from './reviewFeedback.ts';

test('formatReviewFeedback lists the body and inline comments', () => {
  const text = formatReviewFeedback({
    author: 'lauri',
    body: 'Pari korjausta.\n',
    comments: [
      { path: 'src/a.ts', line: 12, body: 'Tämä ei käsittele tyhjää listaa.' },
      { path: 'src/b.ts', line: null, body: 'Nimeä selkeämmin.' },
      { path: 'src/c.ts', line: 3, body: '  ' },
    ],
  });
  assert.equal(
    text,
    [
      'Reviewer: lauri',
      'Pari korjausta.',
      'Comments on the diff:\n\n- `src/a.ts:12`: Tämä ei käsittele tyhjää listaa.\n- `src/b.ts`: Nimeä selkeämmin.',
    ].join('\n\n'),
  );
});

test('hasFeedback needs some text', () => {
  assert.equal(hasFeedback({ author: 'a', body: ' ', comments: [] }), false);
  assert.equal(
    hasFeedback({
      author: 'a',
      body: '',
      comments: [{ path: 'x', line: 1, body: 'fix' }],
    }),
    true,
  );
});
