import { test } from 'node:test';
import assert from 'node:assert/strict';
import { runsToFail } from './staleRuns.ts';
import { STALE_RUN_MS } from './types.ts';

const now = 10 * STALE_RUN_MS;
const cloud = {};
const local = { KANCODE_RUNNER_EXECUTOR: 'local' };
const staleLocal = {
  status: 'running',
  runnerExecutor: 'local' as const,
  heartbeatAt: now - STALE_RUN_MS - 1,
};
const freshLocal = {
  status: 'running',
  runnerExecutor: 'local' as const,
  heartbeatAt: now - 1000,
};

test('cloud fails an old local run', () => {
  assert.deepEqual(runsToFail([staleLocal], cloud, now, null), [staleLocal]);
});

test('cloud fails an old run without a runnerExecutor field', () => {
  const legacy = { status: 'running', heartbeatAt: now - STALE_RUN_MS - 1 };
  assert.deepEqual(runsToFail([legacy], cloud, now, null), [legacy]);
});

test('cloud fails its own stale runs too', () => {
  const staleCloud = {
    status: 'running',
    runnerExecutor: 'cloud_run' as const,
    heartbeatAt: now - STALE_RUN_MS - 1,
  };
  assert.deepEqual(runsToFail([staleCloud], cloud, now, null), [staleCloud]);
});

test('a fresh heartbeat saves the run', () => {
  assert.deepEqual(runsToFail([freshLocal], cloud, now, null), []);
});

test('a run without a heartbeat falls back to a fresh startedAt', () => {
  const started = { status: 'running', startedAt: now - 1000 };
  assert.deepEqual(runsToFail([started], cloud, now, null), []);
});

test('a local machine never fails another machine or the cloud', () => {
  const mine = { ...staleLocal, runnerId: 'a' };
  const other = { ...staleLocal, runnerId: 'b' };
  const cloudRun = { ...staleLocal, runnerExecutor: 'cloud_run' as const };
  assert.deepEqual(runsToFail([mine, other, cloudRun], local, now, 'a'), [
    mine,
  ]);
});

test('unstamped runs count as the local machine’s own', () => {
  assert.deepEqual(runsToFail([staleLocal], local, now, 'a'), [staleLocal]);
});

test('non-running runs are left alone', () => {
  const queued = { status: 'queued', heartbeatAt: 0 };
  const failed = { status: 'failed', heartbeatAt: 0 };
  assert.deepEqual(runsToFail([queued, failed], cloud, now, null), []);
});
