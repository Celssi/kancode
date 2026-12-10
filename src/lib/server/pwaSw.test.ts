import assert from 'node:assert/strict';
import { test } from 'node:test';
import { deploymentRevision, stampServiceWorker } from './pwaSw.ts';

test('stampServiceWorker replaces the cache name', () => {
  const source = "const CACHE_NAME = 'old';\nself.skipWaiting();\n";
  assert.equal(
    stampServiceWorker(source, 'kancode-00042-abc'),
    "const CACHE_NAME = 'kancode-00042-abc';\nself.skipWaiting();\n"
  );
});

test('stampServiceWorker drops characters that would break the script', () => {
  const source = 'const CACHE_NAME = "old";';
  assert.equal(
    stampServiceWorker(source, "rev';alert(1)//"),
    "const CACHE_NAME = 'revalert1';"
  );
});

test('deploymentRevision prefers the Cloud Run revision', () => {
  assert.equal(
    deploymentRevision({
      K_REVISION: ' kancode-00042-abc ',
    } as unknown as NodeJS.ProcessEnv),
    'kancode-00042-abc'
  );
});
