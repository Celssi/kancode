import { test } from 'node:test';
import assert from 'node:assert/strict';
import { occupiedSlots } from './runSlots.ts';
import { STALE_RUN_MS } from './types.ts';

const now = 10 * STALE_RUN_MS;
const cloud = {};
const local = { KANCODE_RUNNER_EXECUTOR: 'local' };
const running = { status: 'running', heartbeatAt: now - 1000 } as const;

test('cloud counts its running runs, legacy rows included', () => {
  const runs = [
    running,
    { ...running, runnerExecutor: 'cloud_run' as const },
    { ...running, runnerExecutor: 'local' as const },
  ];
  assert.equal(occupiedSlots(runs, cloud, null, now), 2);
});

test('stale and non-running runs take no slot', () => {
  const runs = [
    { ...running, heartbeatAt: now - STALE_RUN_MS - 1 },
    { ...running, status: 'queued' },
    { ...running, status: 'failed' },
  ];
  assert.equal(occupiedSlots(runs, cloud, null, now), 0);
});

test('a stale run without heartbeat falls back to startedAt', () => {
  const run = { status: 'running', startedAt: now - 1000 };
  assert.equal(occupiedSlots([run], cloud, null, now), 1);
});

test('locally only this machine and unstamped runs count', () => {
  const runs = [
    { ...running, runnerExecutor: 'local' as const, runnerId: 'a' },
    { ...running, runnerExecutor: 'local' as const, runnerId: 'b' },
    { ...running, runnerExecutor: 'local' as const },
    running,
  ];
  assert.equal(occupiedSlots(runs, local, 'a', now), 2);
});
