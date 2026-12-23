import { test } from 'node:test';
import assert from 'node:assert/strict';
import { agentLimits } from './limits.ts';

test('agentLimits falls back from project to environment to defaults', () => {
  const base = agentLimits({}, {});
  assert.equal(base.model, 'gemini-4-argon');
  assert.equal(base.reviewModel, 'gemini-3.8-flash');
  assert.equal(base.llm.provider, 'gemini');
  assert.equal(base.runBudgetUsd, 20);
  assert.equal(base.maxTurns, 250);

  const fromEnv = agentLimits(
    {},
    {
      KANCODE_RUNNER_EXECUTOR: 'local',
      OLLAMA_MODEL: 'env-model',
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
    { GEMINI_REVIEW_MODEL: 'reviewer' },
    { cloudModel: 'gemini-3.8-flash' }
  );
  assert.equal(fromProject.model, 'gemini-3.8-flash');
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
    { KANCODE_RUNNER_EXECUTOR: 'local', OLLAMA_MODEL: 'env' },
    { localModel: 'qwen:latest' }
  );
  assert.equal(limits.llm.provider, 'ollama');
  assert.equal(limits.model, 'qwen:latest');
});
