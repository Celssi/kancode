import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { Run } from '@shared/types';
import { formatStatsDuration, formatUsd, summarizeRuns } from './stats.ts';

const MIN = 60 * 1000;
const DAY = 24 * 60 * MIN;
// 15.11.2026 12:00 Helsinki (UTC+2).
const NOW = Date.UTC(2026, 10, 15, 10, 0);

function run(patch: Partial<Run>): Run {
  return {
    id: 'r',
    ticketId: 't1',
    projectId: 'p1',
    kind: 'implement',
    status: 'succeeded',
    phase: 'done',
    context: '',
    costUsd: 1,
    turns: 1,
    summary: '',
    error: null,
    executionName: null,
    startedAt: NOW - MIN,
    finishedAt: NOW,
    ...patch,
  };
}

test('summarizeRuns adds up spend by day, month and 30 days', () => {
  const stats = summarizeRuns(
    [
      run({ costUsd: 2 }),
      run({ costUsd: 3, startedAt: NOW - 2 * DAY, finishedAt: NOW - DAY }),
      // Last month, but inside 30 days; still running.
      run({ costUsd: 5, startedAt: NOW - 20 * DAY, finishedAt: null }),
      // Outside every window.
      run({ costUsd: 100, startedAt: NOW - 40 * DAY }),
    ],
    NOW,
  );
  assert.equal(stats.spentTodayUsd, 2);
  assert.equal(stats.spentMonthUsd, 5);
  assert.equal(stats.spent30dUsd, 10);
  assert.equal(stats.finished, 2);
});

test('summarizeRuns ranks projects and tickets and rates outcomes', () => {
  const stats = summarizeRuns(
    [
      run({ ticketId: 'a', costUsd: 1, startedAt: NOW - 10 * MIN }),
      run({
        ticketId: 'b',
        projectId: 'p2',
        costUsd: 4,
        startedAt: NOW - 30 * MIN,
      }),
      run({
        ticketId: 'a',
        costUsd: 1,
        status: 'failed',
        kind: 'fix_ci',
        startedAt: NOW - 20 * MIN,
      }),
    ],
    NOW,
  );
  assert.deepEqual(
    stats.byProject.map((p) => [p.id, p.costUsd, p.runs]),
    [
      ['p2', 4, 1],
      ['p1', 2, 2],
    ],
  );
  assert.deepEqual(
    stats.topTickets.map((t) => [t.id, t.projectId]),
    [
      ['b', 'p2'],
      ['a', 'p1'],
    ],
  );
  assert.equal(stats.successRate, 2 / 3);
  assert.equal(stats.medianDurationMs, 20 * MIN);
  assert.deepEqual(stats.byKind, { implement: 2, fix_ci: 1 });
});

test('summarizeRuns with no runs has no rates', () => {
  const stats = summarizeRuns([], NOW);
  assert.equal(stats.successRate, null);
  assert.equal(stats.medianDurationMs, null);
});

test('formatStatsDuration and formatUsd', () => {
  assert.equal(formatStatsDuration(12 * MIN), '12 min');
  assert.equal(formatStatsDuration(65 * MIN), '1 h 5 min');
  assert.equal(formatStatsDuration(120 * MIN), '2 h');
  assert.equal(formatStatsDuration(45_000), '1 min');
  assert.equal(formatUsd(1.234), '1.23 $');
});
