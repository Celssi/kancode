import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  approvedContext,
  ciClaimRollback,
  closedPullTransition,
  ciActionComment,
  decideCiAction,
  hasConflicts,
  nextAttempts,
} from './flow.ts';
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

test('a fix_ci test-gate hold stops auto-merge and records the files', () => {
  assert.equal(
    decideCiAction({ ...base, testGateHold: true }),
    'hold_for_review'
  );
  assert.equal(decideCiAction({ ...base, testGateHold: false }), 'merge');
  assert.equal(
    decideCiAction({ ...base, state: 'failure', testGateHold: true }),
    'fix'
  );
  const reason =
    'Automaattinen merge on pysäytetty.\n\nMuokatut tai poistetut testitiedostot:\n- `src/a.test.ts`';
  const comment = ciActionComment('hold_for_review', {
    review: null,
    testGateHold: {
      reason,
      files: ['src/a.test.ts'],
      skips: [],
    },
  });
  assert.match(comment, /src\/a\.test\.ts/);
  assert.doesNotMatch(comment, /katselmoinnissa/);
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

test('a conflict is fixed before CI is looked at, within the attempts', () => {
  assert.equal(
    decideCiAction({ ...base, state: 'pending', conflict: true }),
    'resolve_conflicts'
  );
  assert.equal(
    decideCiAction({ ...base, conflict: true, attempts: MAX_ATTEMPTS }),
    'give_up'
  );
  assert.equal(decideCiAction({ ...base, conflict: false }), 'merge');
});

test("hasConflicts reads both of GitHub's signals", () => {
  assert.equal(hasConflicts({ mergeable: false }), true);
  assert.equal(
    hasConflicts({ mergeable: null, mergeable_state: 'dirty' }),
    true
  );
  assert.equal(hasConflicts({ mergeable: null }), false);
  assert.equal(
    hasConflicts({ mergeable: true, mergeable_state: 'clean' }),
    false
  );
});

test("approvedContext carries the plan and the owner's note", () => {
  const risk = {
    level: 'high',
    summary: 'Koskee maksuja.',
    plan: '- vaihe 1',
  } as const;
  assert.equal(
    approvedContext(risk, '  Älä koske webhookiin. '),
    'Risk level high: Koskee maksuja.\n\nPlan:\n- vaihe 1\n\nNote from the owner:\nÄlä koske webhookiin.'
  );
  assert.equal(
    approvedContext(risk, ''),
    'Risk level high: Koskee maksuja.\n\nPlan:\n- vaihe 1'
  );
});

test('a CI claim is rolled back only while it still stands', () => {
  assert.equal(
    ciClaimRollback({ status: 'review', ciState: 'failure' }, 'failure'),
    true
  );
  // A merge moved the ticket on, or a newer result replaced the claim.
  assert.equal(
    ciClaimRollback({ status: 'done', ciState: 'success' }, 'success'),
    false
  );
  assert.equal(
    ciClaimRollback({ status: 'review', ciState: 'pending' }, 'failure'),
    false
  );
});

test('a merged PR moves its ticket to done once', () => {
  assert.deepEqual(closedPullTransition(true, { status: 'review' }, 7), {
    patch: { status: 'done' },
    comment: 'PR #7 mergetty GitHubissa.',
  });
  assert.equal(closedPullTransition(true, { status: 'done' }, 7), null);
});

test('a PR closed unmerged returns a review ticket to the backlog', () => {
  assert.deepEqual(closedPullTransition(false, { status: 'review' }, 7), {
    patch: { status: 'backlog' },
    comment: 'PR #7 suljettiin ilman mergeä.',
  });
  assert.equal(closedPullTransition(false, { status: 'in_progress' }, 7), null);
});

test('a closed PR clears a pending CI state', () => {
  assert.deepEqual(
    closedPullTransition(true, { status: 'todo', ciState: 'pending' }, 7),
    {
      patch: { ciState: 'none', status: 'done' },
      comment: 'PR #7 mergetty GitHubissa.',
    }
  );
  assert.deepEqual(
    closedPullTransition(true, { status: 'done', ciState: 'pending' }, 7),
    { patch: { ciState: 'none' } }
  );
  assert.deepEqual(
    closedPullTransition(false, { status: 'backlog', ciState: 'pending' }, 7),
    { patch: { ciState: 'none' } }
  );
  assert.equal(
    closedPullTransition(true, { status: 'done', ciState: 'success' }, 7),
    null
  );
});
