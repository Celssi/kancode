import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import {
  applyLlmEnv,
  deploymentLlmProvider,
  deploymentRunnerExecutor,
  dispatchClaimsRun,
  maxConcurrentRuns,
  llmEnvOverrides,
  projectLlmProvider,
  requiresAnthropicApiKey,
  resolveLlmConfig,
} from './llm.ts';

describe('resolveLlmConfig', () => {
  test('defaults to anthropic cloud', () => {
    const config = resolveLlmConfig(null, {});
    assert.equal(config.provider, 'anthropic');
    assert.equal(config.model, 'claude-opus-5-5');
    assert.equal(requiresAnthropicApiKey(config), true);
  });

  test('ollama deployment env', () => {
    const config = resolveLlmConfig(null, {
      KANCODE_LLM_PROVIDER: 'ollama',
      CLAUDE_MODEL: 'qwen4:latest',
      ANTHROPIC_BASE_URL: 'http://127.0.0.1:11434',
    });
    assert.equal(config.provider, 'ollama');
    assert.equal(config.model, 'qwen4:latest');
    assert.equal(config.anthropicAuthToken, 'ollama');
    assert.equal(requiresAnthropicApiKey(config), false);
    assert.deepEqual(llmEnvOverrides(config), {
      ANTHROPIC_API_KEY: '',
      ANTHROPIC_BASE_URL: 'http://127.0.0.1:11434',
      ANTHROPIC_AUTH_TOKEN: 'ollama',
      CLAUDE_CODE_MAX_OUTPUT_TOKENS: '65536',
    });
  });

  test('project overrides provider and model', () => {
    const config = resolveLlmConfig(
      {
        agentLlmProvider: 'ollama',
        agentModel: 'custom-model',
      },
      { KANCODE_LLM_PROVIDER: 'anthropic', ANTHROPIC_API_KEY: 'sk' }
    );
    assert.equal(config.provider, 'ollama');
    assert.equal(config.model, 'custom-model');
  });

  test('review model from env', () => {
    const config = resolveLlmConfig(
      { agentModel: 'claude-sonnet-5-5', agentLlmProvider: null },
      { CLAUDE_REVIEW_MODEL: 'claude-haiku-5-5' }
    );
    assert.equal(config.model, 'claude-sonnet-5-5');
    assert.equal(config.reviewModel, 'claude-haiku-5-5');
  });

  test('installation defaults between project and env', () => {
    const config = resolveLlmConfig(
      { agentModel: null, agentLlmProvider: null },
      { CLAUDE_MODEL: 'env-model', KANCODE_LLM_PROVIDER: 'anthropic' },
      {
        defaultAgentModel: 'claude-haiku-5-5',
        defaultAgentLlmProvider: 'anthropic',
      }
    );
    assert.equal(config.model, 'claude-haiku-5-5');
    assert.equal(config.provider, 'anthropic');
  });
});

test('projectLlmProvider uses deployment when unset', () => {
  assert.equal(
    projectLlmProvider({}, { KANCODE_LLM_PROVIDER: 'ollama' }),
    'ollama'
  );
});

test('deploymentRunnerExecutor', () => {
  assert.equal(deploymentRunnerExecutor({}), 'cloud_run');
  assert.equal(
    deploymentRunnerExecutor({ KANCODE_RUNNER_EXECUTOR: 'local' }),
    'local'
  );
});

test('deploymentLlmProvider defaults local to ollama', () => {
  assert.equal(deploymentLlmProvider({}), 'anthropic');
  assert.equal(
    deploymentLlmProvider({ KANCODE_RUNNER_EXECUTOR: 'local' }),
    'ollama'
  );
});

test('dispatchClaimsRun separates local and cloud queue', () => {
  const local = { KANCODE_RUNNER_EXECUTOR: 'local' } as const;
  assert.equal(dispatchClaimsRun({ runnerExecutor: 'local' }, local), true);
  assert.equal(
    dispatchClaimsRun({ runnerExecutor: 'cloud_run' }, local),
    false
  );
  assert.equal(dispatchClaimsRun({}, local), false);
  assert.equal(dispatchClaimsRun({ runnerExecutor: 'cloud_run' }, {}), true);
});

test('applyLlmEnv mutates target', () => {
  const target: Record<string, string | undefined> = {};
  applyLlmEnv(
    resolveLlmConfig(null, {
      KANCODE_LLM_PROVIDER: 'ollama',
      ANTHROPIC_BASE_URL: 'http://localhost:11434',
    }),
    target
  );
  assert.equal(target.ANTHROPIC_AUTH_TOKEN, 'ollama');
  assert.equal(target.ANTHROPIC_BASE_URL, 'http://localhost:11434');
});

describe('maxConcurrentRuns', () => {
  test('cloud default is 2', () => {
    assert.equal(maxConcurrentRuns({}), 2);
  });

  test('local executor defaults to 1', () => {
    assert.equal(maxConcurrentRuns({ KANCODE_RUNNER_EXECUTOR: 'local' }), 1);
  });

  test('env override wins', () => {
    assert.equal(
      maxConcurrentRuns({
        KANCODE_RUNNER_EXECUTOR: 'local',
        KANCODE_MAX_CONCURRENT_RUNS: '3',
      }),
      3
    );
  });
});
