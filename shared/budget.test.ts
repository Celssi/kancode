import { test } from 'node:test';
import assert from 'node:assert/strict';
import { budgetExceeded } from './budget.ts';

test('budgetExceeded only with a positive budget that is used up', () => {
  assert.equal(budgetExceeded(10, null), false);
  assert.equal(budgetExceeded(10, undefined), false);
  assert.equal(budgetExceeded(10, 0), false);
  assert.equal(budgetExceeded(9.99, 10), false);
  assert.equal(budgetExceeded(10, 10), true);
  assert.equal(budgetExceeded(12, 10), true);
});
