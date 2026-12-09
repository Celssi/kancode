import assert from 'node:assert/strict';
import { test } from 'node:test';
import { isRetryableOllamaError } from './llmRetry.ts';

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
