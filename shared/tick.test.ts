import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  CI_RECHECK_MS,
  ciRecheckDue,
  closedPullRecheckDue,
  tickCallerAllowed,
} from './tick.ts';

const now = 10 * CI_RECHECK_MS;
const review = {
  status: 'review',
  ciState: 'pending',
  prNumber: 3,
  updatedAt: now - CI_RECHECK_MS,
} as const;

test('CI pending past the limit is rechecked', () => {
  assert.equal(ciRecheckDue(review, now), true);
});

test('recent, settled or PR-less tickets are not rechecked', () => {
  assert.equal(ciRecheckDue({ ...review, updatedAt: now - 1000 }, now), false);
  assert.equal(ciRecheckDue({ ...review, ciState: 'success' }, now), false);
  assert.equal(ciRecheckDue({ ...review, prNumber: null }, now), false);
  assert.equal(ciRecheckDue({ ...review, status: 'done' }, now), false);
});

test('only the scheduler account for this endpoint may tick', () => {
  const expected = { email: 'sched@x.iam', audience: 'https://k/api/tick' };
  const claims = {
    email: 'sched@x.iam',
    email_verified: true,
    aud: 'https://k/api/tick',
  };
  assert.equal(tickCallerAllowed(claims, expected), true);
  assert.equal(tickCallerAllowed(null, expected), false);
  assert.equal(
    tickCallerAllowed({ ...claims, email: 'other@x.iam' }, expected),
    false
  );
  assert.equal(
    tickCallerAllowed({ ...claims, aud: 'https://evil' }, expected),
    false
  );
  assert.equal(
    tickCallerAllowed({ ...claims, email_verified: false }, expected),
    false
  );
});

test('an idle PR with a settled CI state is read for a missed close', () => {
  const settled = { ...review, ciState: 'success' } as const;
  assert.equal(closedPullRecheckDue(settled, now), true);
  assert.equal(closedPullRecheckDue({ ...review, ciState: 'none' }, now), true);
});

test('pending, recent, PR-less or non-review tickets are not read for a close', () => {
  assert.equal(closedPullRecheckDue(review, now), false);
  const settled = { ...review, ciState: 'success' } as const;
  assert.equal(
    closedPullRecheckDue({ ...settled, updatedAt: now - 1000 }, now),
    false
  );
  assert.equal(
    closedPullRecheckDue({ ...settled, prNumber: null }, now),
    false
  );
  assert.equal(
    closedPullRecheckDue({ ...settled, status: 'done' }, now),
    false
  );
});
