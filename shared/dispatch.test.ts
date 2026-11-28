import { test } from 'node:test';
import assert from 'node:assert/strict';
import { orderQueue } from './dispatch.ts';
import type { Priority } from './types.ts';

const run = (id: string, startedAt: number, priority?: Priority) => ({
  id,
  startedAt,
  priority,
});

test('orderQueue starts high priority first, then the oldest', () => {
  const order = orderQueue([
    run('low-old', 1, 'low'),
    run('normal-new', 5, 'normal'),
    run('high-new', 9, 'high'),
    run('legacy', 3),
    run('high-old', 2, 'high'),
  ]).map(r => r.id);
  assert.deepEqual(order, [
    'high-old',
    'high-new',
    'legacy',
    'normal-new',
    'low-old',
  ]);
});
