import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  isValidRepoName,
  keptReferenceRepos,
  parseRepoMentions,
  referenceDir,
  referenceNote,
  resolveReferenceRepos,
} from './referenceRepos.ts';

const projects = [
  { id: 'k', name: 'Kancode', repoFullName: 'Celssi/kancode' },
  { id: 'p', name: 'paperi', repoFullName: 'Celssi/paperi' },
  { id: 's', name: 'salisiili', repoFullName: 'Celssi/salisiili' },
  { id: 'w', name: 'wryterio', repoFullName: 'Celssi/wryterio-frontend' },
];

test('isValidRepoName accepts owner/repo and rejects shell metacharacters', () => {
  assert.equal(isValidRepoName('Celssi/paperi'), true);
  assert.equal(isValidRepoName('a.b/c-d_e'), true);
  assert.equal(isValidRepoName('Celssi/paperi;rm -rf /'), false);
  assert.equal(isValidRepoName('owner/repo"'), false);
  assert.equal(isValidRepoName('owner/repo extra'), false);
  assert.equal(isValidRepoName('../etc'), false);
  assert.equal(isValidRepoName('onlyowner'), false);
});

test('parseRepoMentions reads @owner/repo and @project, not emails', () => {
  assert.deepEqual(
    parseRepoMentions(
      'Ota mallia @paperi ja @Celssi/salisiili. Kirjoita lauri@celssi.fi'
    ),
    ['paperi', 'Celssi/salisiili']
  );
  assert.deepEqual(parseRepoMentions('(@wryterio)'), ['wryterio']);
  assert.deepEqual(parseRepoMentions('@foo";touch /tmp/x'), ['foo']);
});

test('resolveReferenceRepos keeps connected repos, drops the main one, and caps at 3', () => {
  const repos = resolveReferenceRepos(
    {
      projectId: 'k',
      description: 'Katso @paperi ja @Celssi/kancode sekä @unknown/nope.',
      referenceRepos: ['Celssi/salisiili', 'Celssi/paperi', 'nope/nope'],
    },
    projects
  );
  assert.deepEqual(repos, ['Celssi/salisiili', 'Celssi/paperi']);
  assert.deepEqual(
    resolveReferenceRepos(
      {
        projectId: 'k',
        description: '@salisiili @paperi @wryterio @journario',
        referenceRepos: [],
      },
      [
        ...projects,
        { id: 'j', name: 'journario', repoFullName: 'Celssi/journario' },
      ]
    ),
    ['Celssi/salisiili', 'Celssi/paperi', 'Celssi/wryterio-frontend']
  );
});

test('keptReferenceRepos stores only other connected repos', () => {
  assert.deepEqual(
    keptReferenceRepos(
      ['Celssi/paperi', 'Celssi/kancode', 'evil/repo', 'Celssi/paperi'],
      projects,
      'k'
    ),
    ['Celssi/paperi']
  );
});

test('referenceDir stays inside the root', () => {
  assert.equal(
    referenceDir('/workspace/references', 'Celssi/paperi'),
    '/workspace/references/Celssi__paperi'
  );
  assert.throws(() => referenceDir('/workspace/references', '../paperi'));
  assert.throws(() => referenceDir('/workspace/references', 'a/b;rm'));
});

test('referenceNote tells the agent the checkouts are read-only', () => {
  assert.equal(referenceNote([]), null);
  const note = referenceNote([
    {
      repoFullName: 'Celssi/paperi',
      dir: '/workspace/references/Celssi__paperi',
    },
  ]);
  assert.match(note ?? '', /read-only/);
  assert.match(note ?? '', /only in the main repository/);
  assert.match(note ?? '', /Celssi\/paperi/);
});
