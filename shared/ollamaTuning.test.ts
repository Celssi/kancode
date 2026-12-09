import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  agentSdkEffort,
  ollamaAutoRequeueMax,
  ollamaKeepAlive,
  ollamaPromptAttempts,
  reviewFixRounds,
  separateAssessSession,
} from './ollamaTuning.ts';

test('ollama tuning defaults and overrides', () => {
  assert.equal(ollamaPromptAttempts({}), 8);
  assert.equal(
    ollamaPromptAttempts({ KANCODE_OLLAMA_PROMPT_ATTEMPTS: '3' }),
    3
  );
  assert.equal(ollamaAutoRequeueMax({}), 8);
  assert.equal(agentSdkEffort('anthropic', 'implement', {}), 'high');
  assert.equal(agentSdkEffort('ollama', 'implement', {}), 'xhigh');
  assert.equal(agentSdkEffort('ollama', 'review', {}), 'xhigh');
  assert.equal(
    agentSdkEffort('ollama', 'assess', {
      KANCODE_OLLAMA_ASSESS_EFFORT: 'high',
    }),
    'high'
  );
});

test('reviewFixRounds is lower on Ollama and never above the default', () => {
  assert.equal(reviewFixRounds('anthropic', 2, {}), 2);
  assert.equal(reviewFixRounds('ollama', 2, {}), 1);
  assert.equal(
    reviewFixRounds('ollama', 2, { KANCODE_OLLAMA_REVIEW_FIX_ROUNDS: '0' }),
    0
  );
  assert.equal(
    reviewFixRounds('ollama', 2, { KANCODE_OLLAMA_REVIEW_FIX_ROUNDS: '9' }),
    2
  );
});

test('separateAssessSession and keep-alive defaults', () => {
  assert.equal(separateAssessSession('anthropic', {}), false);
  assert.equal(separateAssessSession('ollama', {}), true);
  assert.equal(
    separateAssessSession('ollama', { KANCODE_OLLAMA_SEPARATE_ASSESS: '0' }),
    false
  );
  assert.equal(ollamaKeepAlive({}), '-1');
  assert.equal(ollamaKeepAlive({ KANCODE_OLLAMA_KEEP_ALIVE: '30m' }), '30m');
});
