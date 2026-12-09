import assert from 'node:assert/strict';
import { test } from 'node:test';
import { agentEnv } from './childEnv.ts';

test('agentEnv drops runner secrets', () => {
  const env = agentEnv({
    PATH: '/usr/bin',
    HOME: '/home/node',
    GITHUB_APP_ID: '1',
    GITHUB_APP_PRIVATE_KEY: 'key',
    GITHUB_WEBHOOK_SECRET: 'hook',
    KANCODE_RUNNER_SECRET: 'run',
    VAPID_PUBLIC_KEY: 'pub',
    VAPID_PRIVATE_KEY: 'priv',
    OTHER_SECRET: 'x',
    DB_PASSWORD: 'y',
    GOOGLE_APPLICATION_CREDENTIALS: '/sa.json',
  });
  assert.deepEqual(env, { PATH: '/usr/bin', HOME: '/home/node' });
});

test('agentEnv keeps the model credentials and settings', () => {
  const env = agentEnv({
    ANTHROPIC_API_KEY: 'sk',
    ANTHROPIC_AUTH_TOKEN: 'ollama',
    ANTHROPIC_BASE_URL: 'http://localhost:11434',
    CLAUDE_CODE_MAX_OUTPUT_TOKENS: '8000',
    UNSET: undefined,
  });
  assert.deepEqual(env, {
    ANTHROPIC_API_KEY: 'sk',
    ANTHROPIC_AUTH_TOKEN: 'ollama',
    ANTHROPIC_BASE_URL: 'http://localhost:11434',
    CLAUDE_CODE_MAX_OUTPUT_TOKENS: '8000',
  });
});
