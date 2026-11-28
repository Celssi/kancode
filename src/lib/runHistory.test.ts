import { test } from 'node:test';
import assert from 'node:assert/strict';
import { formatDuration, runDurationMs, runTotals } from './runHistory.ts';

test('totals add up cost, turns and failures', () => {
  assert.deepEqual(
    runTotals([
      { costUsd: 1.25, turns: 10, status: 'succeeded' },
      { costUsd: 0.5, turns: 3, status: 'failed' },
    ]),
    { count: 2, costUsd: 1.75, turns: 13, failed: 1 }
  );
  assert.deepEqual(runTotals([]), {
    count: 0,
    costUsd: 0,
    turns: 0,
    failed: 0,
  });
});

test('a finished run lasts from start to finish; others have no duration', () => {
  assert.equal(
    runDurationMs({ startedAt: 10_000, finishedAt: 40_000 }),
    30_000
  );
  assert.equal(runDurationMs({ startedAt: 10_000, finishedAt: null }), null);
});

test('durations read naturally', () => {
  assert.equal(formatDuration(45_000), '45 s');
  assert.equal(formatDuration(12 * 60_000), '12 min');
  assert.equal(formatDuration(65 * 60_000), '1 h 5 min');
  assert.equal(formatDuration(120 * 60_000), '2 h');
});
