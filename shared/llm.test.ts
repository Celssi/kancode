import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import {
  applyLlmEnv,
  deploymentLlmProvider,
  deploymentRunnerExecutor,
  dispatchClaimsRun,
  maxConcurrentRuns,
  llmEnvOverrides,
  localRunnerOnline,
  requiresAnthropicApiKey,
  resolveLlmConfig,
  runTargetFor,
} from './llm.ts';

describe('resolveLlmConfig', () => {
  test('defaults to anthropic cloud with Opus', () => {
    const config = resolveLlmConfig({});
    assert.equal(config.provider, 'anthropic');
    assert.equal(config.model, 'claude-opus-5-5');
    assert.equal(requiresAnthropicApiKey(config), true);
  });

  test('ollama deployment env', () => {
    const config = resolveLlmConfig({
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
      CLAUDE_CODE_AUTO_COMPACT_WINDOW: '65536',
    });
  });

  test('ollama compact window follows KANCODE_OLLAMA_CONTEXT_WINDOW', () => {
    const env = {
      KANCODE_RUNNER_EXECUTOR: 'local',
      KANCODE_OLLAMA_CONTEXT_WINDOW: '131072',
    };
    const overrides = llmEnvOverrides(resolveLlmConfig(env), env);
    assert.equal(overrides.CLAUDE_CODE_AUTO_COMPACT_WINDOW, '131072');
    const tiny = { ...env, KANCODE_OLLAMA_CONTEXT_WINDOW: '1000' };
    assert.equal(
      llmEnvOverrides(resolveLlmConfig(tiny), tiny)
        .CLAUDE_CODE_AUTO_COMPACT_WINDOW,
      '65536'
    );
  });

  test('cloud runs get no compact window', () => {
    const overrides = llmEnvOverrides(resolveLlmConfig({}), {});
    assert.equal(overrides.CLAUDE_CODE_AUTO_COMPACT_WINDOW, undefined);
  });

  test('cloud model setting picks the Claude model', () => {
    const config = resolveLlmConfig(
      { CLAUDE_MODEL: 'ignored-in-cloud' },
      { cloudModel: 'claude-sonnet-5-5', localModel: 'qwen:latest' }
    );
    assert.equal(config.provider, 'anthropic');
    assert.equal(config.model, 'claude-sonnet-5-5');
  });

  test('local model setting wins over the runner env', () => {
    const settings = { cloudModel: 'claude-haiku-5-5', localModel: 'qwen:x' };
    const local = { KANCODE_RUNNER_EXECUTOR: 'local', CLAUDE_MODEL: 'env' };
    assert.equal(resolveLlmConfig(local, settings).model, 'qwen:x');
    assert.equal(resolveLlmConfig(local, { localModel: null }).model, 'env');
  });

  test('review model from env', () => {
    const config = resolveLlmConfig(
      { CLAUDE_REVIEW_MODEL: 'claude-haiku-5-5' },
      { cloudModel: 'claude-sonnet-5-5' }
    );
    assert.equal(config.model, 'claude-sonnet-5-5');
    assert.equal(config.reviewModel, 'claude-haiku-5-5');
  });
});

test('runTargetFor defaults to cloud', () => {
  assert.equal(runTargetFor(null), 'cloud_run');
  assert.equal(runTargetFor({}), 'cloud_run');
  assert.equal(runTargetFor({ runnerTarget: 'local' }), 'local');
});

test('runTargetFor: the ticket overrides the toggle', () => {
  const local = { runnerTarget: 'local' as const };
  assert.equal(runTargetFor(local, { runnerTarget: 'cloud_run' }), 'cloud_run');
  assert.equal(runTargetFor({}, { runnerTarget: 'local' }), 'local');
  assert.equal(runTargetFor(local, { runnerTarget: null }), 'local');
  assert.equal(runTargetFor(local, {}), 'local');
});

test('localRunnerOnline needs a fresh heartbeat', () => {
  const now = 1_000_000;
  assert.equal(localRunnerOnline(null, now), false);
  assert.equal(localRunnerOnline({ heartbeatAt: now - 10_000 }, now), true);
  assert.equal(localRunnerOnline({ heartbeatAt: now - 90_000 }, now), true);
  assert.equal(localRunnerOnline({ heartbeatAt: now - 181_000 }, now), false);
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
    resolveLlmConfig({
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
