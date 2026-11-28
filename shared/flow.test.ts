import { test } from 'node:test';
import assert from 'node:assert/strict';
import { decideCiAction, nextAttempts } from './flow.ts';
import { MAX_ATTEMPTS } from './types.ts';

const base = {
  state: 'success',
  reviewBlocking: false,
  mergePolicy: 'auto',
  attempts: 1,
} as const;

test('green CI merges under the auto policy', () => {
  assert.equal(decideCiAction(base), 'merge');
  assert.equal(decideCiAction({ ...base, state: 'none' }), 'merge');
});

test('green CI waits for a person under the manual policy', () => {
  assert.equal(
    decideCiAction({ ...base, mergePolicy: 'manual' }),
    'ready_for_manual_merge'
  );
});

test('blocking review findings hold the merge', () => {
  assert.equal(
    decideCiAction({ ...base, reviewBlocking: true }),
    'hold_for_review'
  );
});

test('pending CI waits', () => {
  assert.equal(decideCiAction({ ...base, state: 'pending' }), 'wait');
});

test('red CI is fixed until the attempts run out', () => {
  assert.equal(decideCiAction({ ...base, state: 'failure' }), 'fix');
  assert.equal(
    decideCiAction({ ...base, state: 'failure', attempts: MAX_ATTEMPTS }),
    'give_up'
  );
});

test('nextAttempts: a restart starts over, review fixes do not count', () => {
  assert.equal(nextAttempts(3, { restart: true, countsAttempt: true }), 1);
  assert.equal(nextAttempts(3, { restart: false, countsAttempt: true }), 4);
  assert.equal(nextAttempts(3, { restart: false, countsAttempt: false }), 3);
});
