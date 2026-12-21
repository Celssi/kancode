import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  agentServerConfig,
  McpServerList,
  mergeSecrets,
  parsePairs,
  redactServer,
  type McpServerSpec,
} from './mcp.ts';

const http: McpServerSpec = {
  name: 'docs',
  type: 'http',
  url: 'https://mcp.example.com/mcp',
  headers: { Authorization: 'Bearer secret' },
};
const stdio: McpServerSpec = {
  name: 'db',
  type: 'stdio',
  command: 'npx',
  args: ['-y', 'some-mcp'],
  env: { DB_URL: 'postgres://x' },
};

test('redactServer keeps names, drops values', () => {
  assert.deepEqual(redactServer(http), {
    name: 'docs',
    type: 'http',
    url: 'https://mcp.example.com/mcp',
    headerNames: ['Authorization'],
  });
  assert.deepEqual(redactServer(stdio), {
    name: 'db',
    type: 'stdio',
    command: 'npx',
    args: ['-y', 'some-mcp'],
    envNames: ['DB_URL'],
  });
});

test('mergeSecrets keeps saved values for empty ones and drops removed keys', () => {
  const merged = mergeSecrets(
    [http, stdio],
    [
      { ...http, headers: { Authorization: '', 'X-New': 'uusi' } },
      { ...stdio, env: {} },
      { ...http, name: 'other', headers: { Token: '' } },
    ]
  );
  assert.deepEqual(merged[0], {
    ...http,
    headers: { Authorization: 'Bearer secret', 'X-New': 'uusi' },
  });
  assert.deepEqual(merged[1], { ...stdio, env: {} });
  // A new server cannot inherit another server's secrets.
  assert.deepEqual(merged[2], { ...http, name: 'other', headers: {} });
});

test('parsePairs reads KEY=VALUE lines', () => {
  assert.deepEqual(parsePairs('A=1\n  B = two=2 \n# note\nKEEP\nEMPTY=\n\n'), {
    A: '1',
    B: 'two=2',
    KEEP: '',
    EMPTY: '',
  });
});

test('McpServerList rejects reserved and repeated names', () => {
  assert.equal(McpServerList.safeParse([http, stdio]).success, true);
  assert.equal(
    McpServerList.safeParse([{ ...http, name: 'kancode' }]).success,
    false
  );
  assert.equal(McpServerList.safeParse([http, http]).success, false);
  assert.equal(
    McpServerList.safeParse([{ ...http, name: 'Iso Nimi' }]).success,
    false
  );
});

test('agentServerConfig maps to the coding agent shape', () => {
  assert.deepEqual(agentServerConfig(http), {
    type: 'http',
    url: 'https://mcp.example.com/mcp',
    headers: { Authorization: 'Bearer secret' },
  });
  assert.deepEqual(agentServerConfig(stdio), {
    type: 'stdio',
    command: 'npx',
    args: ['-y', 'some-mcp'],
    env: { DB_URL: 'postgres://x' },
  });
});
