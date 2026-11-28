import { test } from 'node:test';
import assert from 'node:assert/strict';
import { startOfDay, startOfMonth } from './time.ts';

test('days and months start at midnight in Finnish time', () => {
  // 28.11.2026 01:30 in Helsinki (UTC+2) is still 27.11 in UTC.
  const ts = Date.UTC(2026, 10, 27, 23, 30);
  assert.equal(startOfDay(ts), Date.UTC(2026, 10, 27, 22, 0));
  assert.equal(startOfMonth(ts), Date.UTC(2026, 9, 31, 22, 0));
});

test('summer time is handled', () => {
  // 15.7.2026 in Helsinki is UTC+3.
  const ts = Date.UTC(2026, 6, 15, 12, 0);
  assert.equal(startOfDay(ts), Date.UTC(2026, 6, 14, 21, 0));
  assert.equal(startOfMonth(ts), Date.UTC(2026, 5, 30, 21, 0));
});
