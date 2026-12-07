import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  isValidRepoName,
  MAX_REFERENCE_REPOS,
  normalizeReferenceRepos,
  parseRepoMentions,
  referenceDirName,
  resolveReferenceRepos,
} from './referenceRepos.ts';

const projects = [
  { name: 'kancode', repoFullName: 'Celssi/kancode' },
  { name: 'Verkkosivu', repoFullName: 'acme/web' },
  { name: 'api', repoFullName: 'acme/backend' },
  { name: 'mobiili', repoFullName: 'acme/mobile' },
  { name: 'docs', repoFullName: 'acme/docs' },
];

test('isValidRepoName accepts owner/repo only', () => {
  assert.equal(isValidRepoName('acme/web'), true);
  assert.equal(isValidRepoName('a-b_c.d/e.f-g_h'), true);
  for (const bad of [
    '',
    'acme',
    'acme/web/extra',
    'acme/web; rm -rf /',
    'acme/$(id)',
    'acme/"web"',
    'acme/we b',
    '../etc',
    'acme/..',
    './web',
    'acme/web\n',
  ]) {
    assert.equal(isValidRepoName(bad), false, bad);
  }
});

test('normalizeReferenceRepos drops bad names and duplicates, caps the list', () => {
  assert.deepEqual(
    normalizeReferenceRepos([
      ' acme/web ',
      'ACME/web',
      'bad name/x',
      'acme/backend',
      'acme/mobile',
      'acme/docs',
    ]),
    ['acme/web', 'acme/backend', 'acme/mobile']
  );
});

test('parseRepoMentions finds @owner/repo and @name, not emails or code', () => {
  assert.deepEqual(
    parseRepoMentions(
      'Ota mallia reposta @acme/web. Katso myös @api, (@docs) ja @acme/web.\n' +
        'Mailaa foo@acme/web tai a@b.fi.\n' +
        'Paketti `@types/node` ja\n```\nimport x from "@shared/x";\n```'
    ),
    ['acme/web', 'api', 'docs']
  );
  assert.deepEqual(parseRepoMentions(''), []);
});

test('resolveReferenceRepos joins the list and mentions to connected projects', () => {
  const refs = resolveReferenceRepos(
    {
      referenceRepos: ['acme/mobile', 'stranger/repo'],
      description: 'Mallia @Verkkosivu:sta ja @celssi/kancode sekä @mobile.',
    },
    'Celssi/kancode',
    projects
  );
  assert.deepEqual(
    refs.map(p => p.repoFullName),
    ['acme/mobile', 'acme/web']
  );
});

test('resolveReferenceRepos caps the count', () => {
  const refs = resolveReferenceRepos(
    { description: '@web @backend @mobile @docs' },
    'Celssi/kancode',
    projects
  );
  assert.equal(refs.length, MAX_REFERENCE_REPOS);
  assert.deepEqual(
    refs.map(p => p.repoFullName),
    ['acme/web', 'acme/backend', 'acme/mobile']
  );
});

test('resolveReferenceRepos skips projects with an invalid repo name', () => {
  const refs = resolveReferenceRepos({ description: '@evil' }, 'acme/web', [
    { name: 'evil', repoFullName: 'acme/$(id)' },
  ]);
  assert.deepEqual(refs, []);
});

test('referenceDirName is safe for a path', () => {
  assert.equal(referenceDirName('acme/web'), 'acme__web');
  assert.throws(() => referenceDirName('../x'));
});
