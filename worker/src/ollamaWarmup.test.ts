import assert from 'node:assert/strict';
import { test } from 'node:test';
import { dispatchIntervalMs, loadedContextLength } from './ollamaWarmup.ts';

test('dispatchIntervalMs polls slower locally unless set', () => {
  assert.equal(dispatchIntervalMs({}), 30_000);
  assert.equal(
    dispatchIntervalMs({ KANCODE_RUNNER_EXECUTOR: 'local' }),
    300_000
  );
  assert.equal(
    dispatchIntervalMs({
      KANCODE_RUNNER_EXECUTOR: 'local',
      KANCODE_DISPATCH_INTERVAL_MS: '5000',
    }),
    5000
  );
});

test('loadedContextLength reads the model from /api/ps', () => {
  const ps = {
    models: [
      { name: 'other:latest', context_length: 4096 },
      { name: 'qwen:latest', model: 'qwen:latest', context_length: 8192 },
    ],
  };
  assert.equal(loadedContextLength(ps, 'qwen:latest'), 8192);
  assert.equal(loadedContextLength(ps, 'missing'), null);
  assert.equal(loadedContextLength({}, 'qwen:latest'), null);
  assert.equal(loadedContextLength(null, 'qwen:latest'), null);
});
