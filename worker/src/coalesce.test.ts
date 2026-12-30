import assert from 'node:assert/strict';
import { test } from 'node:test';
import { coalesce } from './coalesce.ts';

test('coalesce runs once more for calls made while running', async () => {
  let runs = 0;
  const release: Array<() => void> = [];
  const gate = new Promise<void>((resolve) => release.push(resolve));
  const task = coalesce(async () => {
    runs++;
    if (runs === 1) await gate;
  });
  const first = task();
  void task();
  void task();
  assert.equal(runs, 1);
  release[0]?.();
  await first;
  assert.equal(runs, 2);
  await task();
  assert.equal(runs, 3);
});
