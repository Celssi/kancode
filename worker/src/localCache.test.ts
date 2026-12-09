import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import {
  checkoutDir,
  readSetupFingerprint,
  reusesCheckouts,
  setupFingerprint,
} from './localCache.ts';

test('reusesCheckouts only for one local run at a time', () => {
  assert.equal(reusesCheckouts({}), false);
  assert.equal(reusesCheckouts({ KANCODE_RUNNER_EXECUTOR: 'local' }), true);
  assert.equal(
    reusesCheckouts({
      KANCODE_RUNNER_EXECUTOR: 'local',
      KANCODE_MAX_CONCURRENT_RUNS: '2',
    }),
    false
  );
  assert.equal(
    reusesCheckouts({
      KANCODE_RUNNER_EXECUTOR: 'local',
      KANCODE_REUSE_CHECKOUT: '0',
    }),
    false
  );
});

test('checkoutDir keeps one directory per repo when reused', () => {
  assert.equal(checkoutDir('/w/repo', 'acme/app', false), '/w/repo');
  assert.equal(
    checkoutDir('/w/repo', 'acme/app', true),
    '/w/repo-repos/acme__app'
  );
  assert.throws(() => checkoutDir('/w/repo', '../evil', true));
});

test('setupFingerprint changes with commands and lock contents only', () => {
  const lock = { name: 'package-lock.json', content: '{"a":1}' };
  const base = setupFingerprint(['npm ci'], [lock]);
  assert.equal(base, setupFingerprint(['npm ci'], [lock]));
  assert.notEqual(base, setupFingerprint(['npm install'], [lock]));
  assert.notEqual(
    base,
    setupFingerprint(['npm ci'], [{ ...lock, content: '{"a":2}' }])
  );
  const yarn = { name: 'yarn.lock', content: 'x' };
  assert.equal(
    setupFingerprint(['npm ci'], [lock, yarn]),
    setupFingerprint(['npm ci'], [yarn, lock])
  );
});

test('readSetupFingerprint reads the lock files in the checkout', async () => {
  const dir = await mkdtemp(path.join(tmpdir(), 'kancode-setup-'));
  after(() => rm(dir, { recursive: true, force: true }));
  const empty = await readSetupFingerprint(dir, ['npm ci']);
  await writeFile(path.join(dir, 'package-lock.json'), '{}');
  const withLock = await readSetupFingerprint(dir, ['npm ci']);
  assert.notEqual(empty, withLock);
  await writeFile(path.join(dir, 'README.md'), 'not a lock file');
  assert.equal(await readSetupFingerprint(dir, ['npm ci']), withLock);
});
