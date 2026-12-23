import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import {
  billedOutputTokens,
  estimateCost,
  overBudget,
  ratesForModel,
} from './cost.ts';

describe('estimateCost', () => {
  test('uses cheaper rates for Flash than Argon', () => {
    const flash = estimateCost('gemini-3.8-flash', 1_000_000, 1_000_000);
    const argon = estimateCost('gemini-4-argon', 1_000_000, 1_000_000);
    assert.ok(flash < argon);
    assert.equal(ratesForModel('unknown').input, 2);
  });

  test('counts thinking tokens as output', () => {
    assert.equal(
      billedOutputTokens({ candidatesTokenCount: 10, thoughtsTokenCount: 40 }),
      50
    );
  });

  test('overBudget stops at the remaining cap', () => {
    assert.equal(overBudget(1, 1), true);
    assert.equal(overBudget(1, 0.9), false);
    assert.equal(overBudget(undefined, 99), false);
  });
});
