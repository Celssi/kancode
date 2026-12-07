import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  DEPLOY_RECHECK_MS,
  DEPLOY_WATCH_MS,
  decideDeployState,
  deployRecheckDue,
  finishDeploy,
  pendingDeploy,
} from './deploy.ts';

test('decideDeployState: only finished checks finish the deploy', () => {
  assert.equal(decideDeployState('success'), 'success');
  assert.equal(decideDeployState('failure'), 'failure');
  assert.equal(decideDeployState('pending'), null);
  assert.equal(decideDeployState('none'), null);
});

test('pendingDeploy starts at the merge', () => {
  assert.deepEqual(pendingDeploy('abc', 100), {
    state: 'pending',
    sha: 'abc',
    mergedAt: 100,
    finishedAt: null,
  });
});

test('finishDeploy records the result with its time', () => {
  const pending = pendingDeploy('abc', 100);
  assert.deepEqual(finishDeploy(pending, 'abc', 'success', 500), {
    state: 'success',
    sha: 'abc',
    mergedAt: 100,
    finishedAt: 500,
  });
  assert.deepEqual(finishDeploy(pending, 'abc', 'failure', 500), {
    state: 'failure',
    sha: 'abc',
    mergedAt: 100,
    finishedAt: 500,
  });
});

test('finishDeploy is idempotent: a repeated result changes nothing', () => {
  const pending = pendingDeploy('abc', 100);
  const done = finishDeploy(pending, 'abc', 'success', 500);
  assert.ok(done);
  assert.equal(finishDeploy(done, 'abc', 'success', 900), null);
  const failed = finishDeploy(pending, 'abc', 'failure', 500);
  assert.equal(finishDeploy(failed, 'abc', 'failure', 900), null);
});

test('finishDeploy ignores other commits, no result and missing deploys', () => {
  const pending = pendingDeploy('abc', 100);
  assert.equal(finishDeploy(pending, 'other', 'success', 500), null);
  assert.equal(finishDeploy(pending, 'abc', null, 500), null);
  assert.equal(finishDeploy(pending, 'abc', 'pending', 500), null);
  assert.equal(finishDeploy(null, 'abc', 'success', 500), null);
  assert.equal(finishDeploy(undefined, 'abc', 'success', 500), null);
});

test('finishDeploy: a re-run can fix a failure, but a success stays', () => {
  const pending = pendingDeploy('abc', 100);
  const failed = finishDeploy(pending, 'abc', 'failure', 500);
  assert.equal(finishDeploy(failed, 'abc', 'success', 900)?.state, 'success');
  const done = finishDeploy(pending, 'abc', 'success', 500);
  assert.equal(finishDeploy(done, 'abc', 'failure', 900), null);
});

test('deployRecheckDue: pending deploys between the grace and the watch window', () => {
  const deploy = pendingDeploy('abc', 0);
  assert.equal(deployRecheckDue(deploy, DEPLOY_RECHECK_MS - 1), false);
  assert.equal(deployRecheckDue(deploy, DEPLOY_RECHECK_MS), true);
  assert.equal(deployRecheckDue(deploy, DEPLOY_WATCH_MS - 1), true);
  assert.equal(deployRecheckDue(deploy, DEPLOY_WATCH_MS), false);
  const done = finishDeploy(deploy, 'abc', 'success', 1);
  assert.equal(deployRecheckDue(done, DEPLOY_RECHECK_MS), false);
  assert.equal(deployRecheckDue(null, DEPLOY_RECHECK_MS), false);
});
