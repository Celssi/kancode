import { test } from 'node:test';
import assert from 'node:assert/strict';
import { attachmentPrefix, pullCleanup } from './cleanup.ts';

test('an unmerged PR is closed and its branch deleted', () => {
  assert.deepEqual(
    pullCleanup({ status: 'review', prNumber: 7, branch: 'kancode/ab-x' }),
    { closePull: 7, deleteBranch: 'kancode/ab-x' }
  );
});

test('a done ticket keeps its merged PR and branch', () => {
  assert.deepEqual(
    pullCleanup({ status: 'done', prNumber: 7, branch: 'kancode/ab-x' }),
    { closePull: null, deleteBranch: null }
  );
});

test('a WIP branch without a PR is deleted; other branches are not', () => {
  assert.deepEqual(
    pullCleanup({ status: 'failed', prNumber: null, branch: 'kancode/ab' }),
    { closePull: null, deleteBranch: 'kancode/ab' }
  );
  assert.deepEqual(
    pullCleanup({ status: 'failed', prNumber: null, branch: 'main' }),
    { closePull: null, deleteBranch: null }
  );
});

test('attachments live under the ticket prefix', () => {
  assert.equal(attachmentPrefix('t1'), 'tickets/t1/');
});
