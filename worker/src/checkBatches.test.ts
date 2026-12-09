import assert from 'node:assert/strict';
import { test } from 'node:test';
import { checkBatches } from './checkBatches.ts';

const all = ['npm run lint', 'npm run typecheck', 'npm test'];

test('checkBatches runs everything on the first attempt', () => {
  assert.deepEqual(checkBatches(all, [], true), [all]);
});

test('checkBatches runs failed checks first after a fix', () => {
  assert.deepEqual(checkBatches(all, ['npm test'], true), [
    ['npm test'],
    ['npm run lint', 'npm run typecheck'],
  ]);
});

test('checkBatches keeps one batch when not failed-first', () => {
  assert.deepEqual(checkBatches(all, ['npm test'], false), [all]);
});

test('checkBatches skips an empty rest batch', () => {
  assert.deepEqual(checkBatches(['npm test'], ['npm test'], true), [
    ['npm test'],
  ]);
});
