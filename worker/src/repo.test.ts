import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { cloneReference, mergeRef } from './repo.ts';
import { must } from './shell.ts';

/** A repo where `main` and `feature` both changed line 1 of a.txt. */
async function divergedRepo(featureLine: string, mainLine: string) {
  const dir = await mkdtemp(path.join(tmpdir(), 'kancode-merge-'));
  after(() => rm(dir, { recursive: true, force: true }));
  const git = (args: string) => must(`git ${args}`, { cwd: dir });
  await git('init -q -b main');
  await git('config user.name Test');
  await git('config user.email test@example.com');
  await writeFile(path.join(dir, 'a.txt'), 'base\n');
  await writeFile(path.join(dir, 'b.txt'), 'b\n');
  await git('add -A');
  await git('commit -q -m base');
  await git('checkout -q -b feature');
  await writeFile(path.join(dir, 'a.txt'), `${featureLine}\n`);
  await git('commit -qam feature');
  await git('checkout -q main');
  await writeFile(path.join(dir, 'a.txt'), `${mainLine}\n`);
  await writeFile(path.join(dir, 'b.txt'), 'b from main\n');
  await git('commit -qam main');
  await git('checkout -q feature');
  return { dir, git };
}

test('mergeRef returns the files left in conflict', async () => {
  const { dir } = await divergedRepo('feature', 'main');
  assert.deepEqual(await mergeRef(dir, 'main'), ['a.txt']);
  assert.match(await readFile(path.join(dir, 'a.txt'), 'utf8'), /<<<<<<</);
  assert.equal(
    await readFile(path.join(dir, 'b.txt'), 'utf8'),
    'b from main\n'
  );
});

test('mergeRef commits a clean merge', async () => {
  const { dir, git } = await divergedRepo('same', 'same');
  assert.deepEqual(await mergeRef(dir, 'main'), []);
  assert.equal((await git('status --porcelain')).trim(), '');
  assert.match(await git('log -1 --format=%s'), /^Merge branch 'main'/);
});

test('cloneReference copies the repo and leaves no credentials in it', async () => {
  const root = await mkdtemp(path.join(tmpdir(), 'kancode-ref-'));
  after(() => rm(root, { recursive: true, force: true }));
  const source = path.join(root, 'source');
  const git = (args: string) => must(`git ${args}`, { cwd: source });
  await must(`git init -q -b main "${source}"`);
  await git('config user.name Test');
  await git('config user.email test@example.com');
  await writeFile(path.join(source, 'README.md'), 'malli\n');
  await git('add -A');
  await git('commit -q -m first');

  const dir = await cloneReference({
    parentDir: path.join(root, 'references'),
    repoFullName: 'acme/web',
    token: 'secret-token',
    url: `file://${source}`,
  });
  assert.equal(dir, path.join(root, 'references', 'acme__web'));
  assert.equal(await readFile(path.join(dir, 'README.md'), 'utf8'), 'malli\n');
  const config = await readFile(path.join(dir, '.git', 'config'), 'utf8');
  assert.doesNotMatch(config, /secret-token/);
  assert.match(config, /url = https:\/\/github\.com\/acme\/web\.git/);
});

test('cloneReference refuses names that are not owner/repo', async () => {
  await assert.rejects(
    cloneReference({
      parentDir: tmpdir(),
      repoFullName: 'acme/$(touch pwned)',
      token: 't',
    }),
    /Virheellinen repon nimi/
  );
});
