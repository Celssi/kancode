import { test } from 'node:test';
import assert from 'node:assert/strict';
import { agentLimits } from './limits.ts';

test('agentLimits falls back from project to environment to defaults', () => {
  assert.deepEqual(agentLimits({}, {}), {
    model: 'claude-opus-5-5',
    reviewModel: 'claude-opus-5-5',
    runBudgetUsd: 20,
    maxTurns: 250,
  });
  assert.deepEqual(
    agentLimits(
      {},
      {
        CLAUDE_MODEL: 'env-model',
        MAX_RUN_BUDGET_USD: '8',
        MAX_RUN_TURNS: '90',
      }
    ),
    {
      model: 'env-model',
      reviewModel: 'env-model',
      runBudgetUsd: 8,
      maxTurns: 90,
    }
  );
  assert.deepEqual(
    agentLimits(
      { agentModel: 'claude-sonnet-5-5', maxRunBudgetUsd: 3, maxTurns: 40 },
      { CLAUDE_MODEL: 'env-model', CLAUDE_REVIEW_MODEL: 'reviewer' }
    ),
    {
      model: 'claude-sonnet-5-5',
      reviewModel: 'reviewer',
      runBudgetUsd: 3,
      maxTurns: 40,
    }
  );
});

test('agentLimits ignores zero, negative and broken numbers', () => {
  const limits = agentLimits(
    { agentModel: null, maxRunBudgetUsd: 0, maxTurns: -5 },
    { MAX_RUN_BUDGET_USD: 'abc' }
  );
  assert.equal(limits.runBudgetUsd, 20);
  assert.equal(limits.maxTurns, 250);
});
