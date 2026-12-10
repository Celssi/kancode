import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  isImageInputError,
  isImagePath,
  isRetryableOllamaError,
  RETRY_NUDGE,
  retryPlan,
} from './llmRetry.ts';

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

test('isImagePath matches files Read sends as images', () => {
  assert.equal(isImagePath('/repo/public/icon-512.PNG'), true);
  assert.equal(isImagePath('shot.jpeg'), true);
  assert.equal(isImagePath('logo.svg'), false);
  assert.equal(isImagePath('src/image.ts'), false);
});

test('an image error starts the next attempt clean', () => {
  assert.equal(
    isImageInputError(
      'API Error: 500 image input is not supported - hint: if this is unexpected, you may need to provide the mmproj.'
    ),
    true
  );
  assert.equal(
    isImageInputError('API Error: 500 llama-server returned'),
    false
  );
  assert.deepEqual(
    retryPlan({
      attempt: 2,
      attempts: 4,
      prompt: 'p',
      before: 's0',
      failed: 's1',
      imageError: true,
    }),
    { resume: null, prompt: 'p' }
  );
});
