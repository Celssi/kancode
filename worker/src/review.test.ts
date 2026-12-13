import { test } from 'node:test';
import assert from 'node:assert/strict';
import { reviewerRules } from './review.ts';

test('the reviewer treats weakened or skipped tests as a blocker', () => {
  const rules = reviewerRules('anthropic');
  assert.match(rules, /weakened, deleted or skipped/);
  assert.match(rules, /\.skip/);
  assert.match(rules, /xdescribe/);
  assert.match(
    rules,
    /tests or checks were weakened, skipped or suppressed instead of fixing the cause/
  );
});
