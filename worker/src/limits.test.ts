import { test } from 'node:test';
import assert from 'node:assert/strict';
import { agentLimits } from './limits.ts';

test('agentLimits falls back from project to environment to defaults', () => {
  const base = agentLimits({}, {});
  assert.equal(base.model, 'claude-opus-5-5');
  assert.equal(base.reviewModel, 'claude-opus-5-5');
  assert.equal(base.llm.provider, 'anthropic');
  assert.equal(base.runBudgetUsd, 20);
  assert.equal(base.maxTurns, 250);

  const fromEnv = agentLimits(
    {},
    {
      KANCODE_RUNNER_EXECUTOR: 'local',
      CLAUDE_MODEL: 'env-model',
      MAX_RUN_BUDGET_USD: '8',
      MAX_RUN_TURNS: '90',
    }
  );
  assert.equal(fromEnv.model, 'env-model');
  assert.equal(fromEnv.reviewModel, 'env-model');
  assert.equal(fromEnv.runBudgetUsd, 8);
  assert.equal(fromEnv.maxTurns, 90);

  const fromProject = agentLimits(
    { maxRunBudgetUsd: 3, maxTurns: 40 },
    { CLAUDE_REVIEW_MODEL: 'reviewer' },
    { cloudModel: 'claude-sonnet-5-5' }
  );
  assert.equal(fromProject.model, 'claude-sonnet-5-5');
  assert.equal(fromProject.reviewModel, 'reviewer');
  assert.equal(fromProject.runBudgetUsd, 3);
  assert.equal(fromProject.maxTurns, 40);
});

test('agentLimits ignores zero, negative and broken numbers', () => {
  const limits = agentLimits(
    { maxRunBudgetUsd: 0, maxTurns: -5 },
    { MAX_RUN_BUDGET_USD: 'abc' }
  );
  assert.equal(limits.runBudgetUsd, 20);
  assert.equal(limits.maxTurns, 250);
});

test('local runner uses the local model setting', () => {
  const limits = agentLimits(
    {},
    { KANCODE_RUNNER_EXECUTOR: 'local', CLAUDE_MODEL: 'env' },
    { localModel: 'qwen:latest' }
  );
  assert.equal(limits.llm.provider, 'ollama');
  assert.equal(limits.model, 'qwen:latest');
});
