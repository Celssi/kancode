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

test('agentEnv keeps the model settings', () => {
  const env = agentEnv({
    OLLAMA_BASE_URL: 'http://localhost:11434',
    GEMINI_MODEL: 'gemini-4-argon',
    UNSET: undefined,
  });
  assert.deepEqual(env, {
    OLLAMA_BASE_URL: 'http://localhost:11434',
    GEMINI_MODEL: 'gemini-4-argon',
  });
});
