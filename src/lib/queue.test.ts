import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { Priority, RunStatus } from '@shared/types';
import { STALE_RUN_MS } from '../../shared/types.ts';
import { buildQueue, type ActiveRun } from './queue.ts';

const run = (
  id: string,
  status: RunStatus,
  startedAt: number,
  extra: { priority?: Priority; heartbeatAt?: number } = {},
): ActiveRun => ({
  id,
  ticketId: `t-${id}`,
  projectId: 'p',
  kind: 'implement',
  status,
  phase: 'starting',
  context: '',
  costUsd: 0,
  turns: 0,
  summary: '',
  error: null,
  executionName: null,
  startedAt,
  finishedAt: null,
  ...extra,
});

test('buildQueue lists running runs oldest first, then the queue in start order', () => {
  const now = 1000;
  const view = buildQueue(
    [
      run('q-low', 'queued', 100, { priority: 'low' }),
      run('r-new', 'running', 500, { heartbeatAt: 900 }),
      run('q-high', 'queued', 400, { priority: 'high' }),
      run('r-old', 'running', 200, { heartbeatAt: 950 }),
      run('q-legacy', 'queued', 300),
    ],
    now,
  );
  assert.deepEqual(
    view.running.map((e) => e.run.id),
    ['r-old', 'r-new'],
  );
  assert.deepEqual(
    view.queued.map((e) => [e.run.id, e.position]),
    [
      ['q-high', 1],
      ['q-legacy', 2],
      ['q-low', 3],
    ],
  );
  assert.equal(view.running[0]?.position, null);
  assert.equal(view.running[0]?.elapsedMs, 800);
  assert.equal(view.queued[0]?.elapsedMs, 600);
});

test('buildQueue marks a running run without a recent heartbeat stale', () => {
  const now = STALE_RUN_MS + 10_000;
  const view = buildQueue(
    [
      run('dead', 'running', 0, { heartbeatAt: 1 }),
      run('alive', 'running', 0, { heartbeatAt: now - 1000 }),
      run('waiting', 'queued', 0),
    ],
    now,
  );
  assert.deepEqual(
    view.running.map((e) => [e.run.id, e.stale]),
    [
      ['dead', true],
      ['alive', false],
    ],
  );
  assert.equal(view.queued[0]?.stale, false);
});

test('buildQueue never reports negative time for clock skew', () => {
  const view = buildQueue([run('future', 'queued', 2000)], 1000);
  assert.equal(view.queued[0]?.elapsedMs, 0);
});

test('buildQueue of nothing is empty', () => {
  assert.deepEqual(buildQueue([], 0), { running: [], queued: [] });
});
