import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import {
  applyLlmEnv,
  budgetAppliesInUsd,
  deploymentLlmProvider,
  deploymentRunnerExecutor,
  dispatchClaimsRun,
  maxConcurrentRuns,
  llmEnvOverrides,
  localRunnerOnline,
  resolveLlmConfig,
  runTargetFor,
} from './llm.ts';

describe('resolveLlmConfig', () => {
  test('defaults to gemini cloud with Argon', () => {
    const config = resolveLlmConfig({});
    assert.equal(config.provider, 'gemini');
    assert.equal(config.model, 'gemini-4-argon');
    assert.equal(config.reviewModel, 'gemini-3.8-flash');
    assert.equal(config.ticketModel, 'gemini-3.8-flash');
    assert.equal(config.geminiProject, 'celssi');
    assert.equal(config.geminiLocation, 'eu');
    assert.equal(budgetAppliesInUsd(config), true);
  });

  test('old anthropic provider maps to gemini', () => {
    const config = resolveLlmConfig({ KANCODE_LLM_PROVIDER: 'anthropic' });
    assert.equal(config.provider, 'gemini');
    assert.equal(config.model, 'gemini-4-argon');
  });

  test('ollama deployment env', () => {
    const config = resolveLlmConfig({
      KANCODE_LLM_PROVIDER: 'ollama',
      OLLAMA_MODEL: 'qwen4:latest',
      OLLAMA_BASE_URL: 'http://127.0.0.1:11434',
    });
    assert.equal(config.provider, 'ollama');
    assert.equal(config.model, 'qwen4:latest');
    assert.equal(config.ticketModel, 'qwen4:latest');
    assert.equal(config.reviewModel, 'qwen4:latest');
    assert.equal(config.ollamaBaseUrl, 'http://127.0.0.1:11434');
    assert.equal(budgetAppliesInUsd(config), false);
    assert.deepEqual(llmEnvOverrides(config), {
      OLLAMA_BASE_URL: 'http://127.0.0.1:11434',
    });
  });

  test('legacy CLAUDE_MODEL still names the local Ollama model', () => {
    const config = resolveLlmConfig({
      KANCODE_LLM_PROVIDER: 'ollama',
      CLAUDE_MODEL: 'qwen4:latest',
      ANTHROPIC_BASE_URL: 'http://127.0.0.1:11434',
    });
    assert.equal(config.model, 'qwen4:latest');
    assert.equal(config.ollamaBaseUrl, 'http://127.0.0.1:11434');
  });

  test('cloud runs get Gemini env', () => {
    const overrides = llmEnvOverrides(resolveLlmConfig({}));
    assert.equal(overrides.GOOGLE_CLOUD_PROJECT, 'celssi');
    assert.equal(overrides.GOOGLE_CLOUD_GEMINI_LOCATION, 'eu');
    assert.equal(overrides.GEMINI_MODEL, 'gemini-4-argon');
  });

  test('cloud model setting picks the Gemini model', () => {
    const config = resolveLlmConfig(
      { GEMINI_MODEL: 'ignored-in-cloud' },
      { cloudModel: 'gemini-3.8-flash', localModel: 'qwen:latest' }
    );
    assert.equal(config.provider, 'gemini');
    assert.equal(config.model, 'gemini-3.8-flash');
    assert.equal(config.reviewModel, 'gemini-3.8-flash');
    assert.equal(config.ticketModel, 'gemini-3.8-flash');
  });

  test('old Claude cloud models map to Argon', () => {
    const config = resolveLlmConfig(
      {},
      { cloudModel: 'claude-sonnet-5-5', localModel: 'qwen:latest' }
    );
    assert.equal(config.model, 'gemini-4-argon');
  });

  test('local model setting wins over the runner env', () => {
    const settings = { cloudModel: 'gemini-3.5-flash', localModel: 'qwen:x' };
    const local = { KANCODE_RUNNER_EXECUTOR: 'local', OLLAMA_MODEL: 'env' };
    assert.equal(resolveLlmConfig(local, settings).model, 'qwen:x');
    assert.equal(resolveLlmConfig(local, { localModel: null }).model, 'env');
  });

  test('review model from env', () => {
    const config = resolveLlmConfig(
      { GEMINI_REVIEW_MODEL: 'gemini-3.8-flash' },
      { cloudModel: 'gemini-4-argon' }
    );
    assert.equal(config.model, 'gemini-4-argon');
    assert.equal(config.reviewModel, 'gemini-3.8-flash');
  });

  test('ticket model from env', () => {
    const config = resolveLlmConfig({
      GEMINI_TICKET_MODEL: 'gemini-3.5-flash',
    });
    assert.equal(config.ticketModel, 'gemini-3.5-flash');
    assert.equal(config.model, 'gemini-4-argon');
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
  assert.equal(deploymentLlmProvider({}), 'gemini');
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
      OLLAMA_BASE_URL: 'http://localhost:11434',
    }),
    target
  );
  assert.equal(target.OLLAMA_BASE_URL, 'http://localhost:11434');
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
