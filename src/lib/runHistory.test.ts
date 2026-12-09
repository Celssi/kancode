import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  formatDuration,
  formatTokPerSec,
  outputTokensPerSecond,
  runDurationMs,
  runTotals,
  summarizeActiveRuns,
  summarizeFinishedRuns,
} from './runHistory.ts';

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

test('output token rate needs tokens and positive duration', () => {
  assert.equal(outputTokensPerSecond(500, 10_000), 50);
  assert.equal(outputTokensPerSecond(undefined, 10_000), null);
});

test('summarizeFinishedRuns aggregates 24h-style lists', () => {
  const stats = summarizeFinishedRuns([
    {
      costUsd: 1,
      turns: 5,
      status: 'succeeded',
      startedAt: 0,
      finishedAt: 60_000,
      outputTokens: 600,
    },
    {
      costUsd: 0.5,
      turns: 2,
      status: 'failed',
      startedAt: 100,
      finishedAt: 30_100,
      outputTokens: 300,
    },
  ]);
  assert.equal(stats.count, 2);
  assert.equal(stats.outputTokens, 900);
  assert.equal(stats.successRate, 0.5);
  assert.equal(stats.medianOutputTokPerSec, 10);
});

test('summarizeActiveRuns weights tok/s by elapsed time', () => {
  const live = summarizeActiveRuns([
    {
      run: { turns: 3, outputTokens: 100, costUsd: 0 },
      elapsedMs: 10_000,
    },
  ]);
  assert.equal(live.count, 1);
  assert.equal(live.outputTokPerSec, 10);
});

test('formatTokPerSec', () => {
  assert.equal(formatTokPerSec(0.4), '0.40 tok/s');
  assert.equal(formatTokPerSec(42.2), '42.2 tok/s');
});
