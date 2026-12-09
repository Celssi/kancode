import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  agentSdkEffort,
  ollamaAutoRequeueMax,
  ollamaPromptAttempts,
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
