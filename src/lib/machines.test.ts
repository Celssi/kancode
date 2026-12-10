import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Run } from '../../shared/types.ts';
import {
  buildMachines,
  coveredMs,
  CLOUD_NODE_ID,
  machineIdOf,
  phaseIndex,
  totalCapacity,
} from './machines.ts';
import type { QueueEntry } from './queue.ts';

const HOUR = 60 * 60 * 1000;
const now = 100 * HOUR;

function run(partial: Partial<Run>): Run {
  return {
    id: 'r',
    ticketId: 't',
    projectId: 'p',
    kind: 'implement',
    status: 'succeeded',
    phase: 'done',
    context: '',
    costUsd: 0,
    turns: 0,
    summary: '',
    error: null,
    executionName: null,
    startedAt: now - 2 * HOUR,
    finishedAt: now - HOUR,
    ...partial,
  };
}

test('machineIdOf: cloud, stamped machine, legacy local', () => {
  assert.equal(machineIdOf({ runnerExecutor: 'cloud_run' }), CLOUD_NODE_ID);
  assert.equal(machineIdOf({}), CLOUD_NODE_ID);
  assert.equal(
    machineIdOf({ runnerExecutor: 'local', runnerId: 'mac-b' }),
    'mac-b'
  );
  assert.equal(machineIdOf({ runnerExecutor: 'local' }), 'local');
});

test('buildMachines groups work and stats per node', () => {
  const live: QueueEntry = {
    run: run({
      id: 'live',
      status: 'running',
      phase: 'implementing',
      runnerExecutor: 'local',
      runnerId: 'mac-b',
      finishedAt: null,
      startedAt: now - HOUR,
    }),
    position: null,
    elapsedMs: HOUR,
    stale: false,
  };
  const machines = buildMachines({
    runners: [
      {
        runnerId: 'mac-a',
        heartbeatAt: now - 1000,
        defaultModel: null,
        models: [],
        maxRuns: 2,
      },
      {
        runnerId: 'mac-b',
        heartbeatAt: now - 1000,
        defaultModel: null,
        models: [],
      },
      {
        runnerId: 'old',
        heartbeatAt: now - 48 * HOUR,
        defaultModel: null,
        models: [],
      },
    ],
    running: [live],
    recent: [
      run({ id: 'a1', runnerExecutor: 'local', runnerId: 'mac-a' }),
      run({
        id: 'a2',
        runnerExecutor: 'local',
        runnerId: 'mac-a',
        status: 'failed',
      }),
      run({ id: 'c1', runnerExecutor: 'cloud_run', costUsd: 2 }),
      // From before runner ids: no card.
      run({ id: 'l1', runnerExecutor: 'local' }),
      run({
        id: 'q1',
        runnerExecutor: 'local',
        status: 'queued',
        finishedAt: null,
      }),
    ],
    now,
    windowMs: 24 * HOUR,
    cloudCapacity: 3,
  });
  assert.deepEqual(
    machines.map(m => m.id),
    ['mac-b', 'mac-a', CLOUD_NODE_ID]
  );
  // mac-a announces 2, mac-b is an old runner (1), the cloud 3.
  assert.deepEqual(
    machines.map(m => m.capacity),
    [1, 2, 3]
  );
  assert.equal(totalCapacity(machines), 6);
  const [b, a, cloud] = machines;
  assert.equal(b?.running.length, 1);
  assert.equal(a?.stats.count, 2);
  assert.equal(a?.stats.successRate, 0.5);
  // a1 and a2 ran at the same time: one hour of busy time.
  assert.equal(a?.utilization, 1 / 24);
  assert.equal(cloud?.stats.costUsd, 2);
  assert.equal(cloud?.online, true);
});

test('an offline or unready machine adds no capacity', () => {
  const machines = buildMachines({
    runners: [
      {
        runnerId: 'gone',
        heartbeatAt: now - 2 * HOUR,
        defaultModel: null,
        models: [],
        maxRuns: 4,
      },
      {
        runnerId: 'broken',
        heartbeatAt: now - 1000,
        defaultModel: null,
        models: [],
        problems: ['Ollama ei vastaa.'],
        maxRuns: 4,
      },
    ],
    running: [],
    recent: [],
    now,
    windowMs: 24 * HOUR,
    cloudCapacity: 2,
  });
  assert.equal(totalCapacity(machines), 2);
});

test('phaseIndex follows the track', () => {
  assert.equal(phaseIndex('starting'), 0);
  assert.equal(phaseIndex('implementing'), 4);
  assert.equal(phaseIndex('done'), -1);
});

test('coveredMs counts overlapping runs once and clips to the window', () => {
  assert.equal(
    coveredMs(
      [
        [0, 10],
        [5, 15],
        [20, 30],
        [-10, 2],
      ],
      0,
      25
    ),
    20
  );
  assert.equal(coveredMs([], 0, 10), 0);
});
