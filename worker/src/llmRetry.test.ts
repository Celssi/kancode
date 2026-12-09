import assert from 'node:assert/strict';
import { test } from 'node:test';
import { isRetryableOllamaError, RETRY_NUDGE, retryPlan } from './llmRetry.ts';

test('isRetryableOllamaError matches llama-server tool JSON flakes', () => {
  assert.equal(
    isRetryableOllamaError(
      'API Error: 500 llama-server returned invalid tool call arguments for "Read": unexpected end of JSON input'
    ),
    true
  );
  assert.equal(isRetryableOllamaError('budget exceeded'), false);
  assert.equal(
    isRetryableOllamaError(
      "Claude's response exceeded the 65536 output token maximum"
    ),
    true
  );
});

test('retryPlan continues the broken conversation, then starts clean', () => {
  const base = { attempts: 4, prompt: 'fix it', before: 's0', failed: null };
  assert.deepEqual(retryPlan({ ...base, attempt: 1 }), {
    resume: 's0',
    prompt: 'fix it',
  });
  assert.deepEqual(retryPlan({ ...base, attempt: 2, failed: 's1' }), {
    resume: 's1',
    prompt: RETRY_NUDGE,
  });
  assert.deepEqual(retryPlan({ ...base, attempt: 3 }), {
    resume: 's0',
    prompt: 'fix it',
  });
  assert.deepEqual(retryPlan({ ...base, attempt: 4, failed: 's3' }), {
    resume: null,
    prompt: 'fix it',
  });
});
