import { test } from 'node:test';
import assert from 'node:assert/strict';
import { branchName, newTicket } from './types.ts';
import { combineChecks } from './ci.ts';

test('branchName slugs Finnish titles', () => {
  assert.equal(
    branchName({ id: 'abcdefghijk', title: 'Lisää kirjautuminen: Äö-testi!' }),
    'kancode/abcdefgh-lisaa-kirjautuminen-ao-testi'
  );
  assert.equal(
    branchName({ id: 'abcdefghijk', title: '!!!' }),
    'kancode/abcdefgh'
  );
});

const done = (conclusion: string) => ({
  name: conclusion,
  status: 'completed',
  conclusion,
});

test('combineChecks', () => {
  assert.equal(combineChecks([], []), 'none');
  assert.equal(
    combineChecks([done('success'), done('skipped')], []),
    'success'
  );
  assert.equal(
    combineChecks(
      [done('success'), { name: 'b', status: 'in_progress', conclusion: null }],
      []
    ),
    'pending'
  );
  assert.equal(
    combineChecks(
      [done('failure'), { name: 'b', status: 'queued', conclusion: null }],
      []
    ),
    'failure'
  );
  assert.equal(
    combineChecks([done('success')], [{ state: 'pending' }]),
    'pending'
  );
  assert.equal(combineChecks([], [{ state: 'error' }]), 'failure');
});

const f = (severity: 'blocker' | 'major' | 'minor' | 'nit') => ({
  severity,
  file: null,
  line: null,
  issue: severity,
  suggestion: null,
});

test('blockingFindings keeps blocker and major only', async () => {
  const { blockingFindings } = await import('./types.ts');
  assert.deepEqual(
    blockingFindings([f('nit'), f('major'), f('minor'), f('blocker')]).map(
      x => x.severity
    ),
    ['major', 'blocker']
  );
});

test('runStillActive: queued always, running until the heartbeat is stale', async () => {
  const { runStillActive, STALE_RUN_MS } = await import('./types.ts');
  const now = 10 * STALE_RUN_MS;
  assert.equal(runStillActive({ status: 'queued' }, now), true);
  assert.equal(
    runStillActive({ status: 'running', heartbeatAt: now - 1000 }, now),
    true
  );
  assert.equal(
    runStillActive(
      { status: 'running', heartbeatAt: now - STALE_RUN_MS - 1 },
      now
    ),
    false
  );
  // Without a heartbeat, the start time counts.
  assert.equal(
    runStillActive({ status: 'running', startedAt: now - 1000 }, now),
    true
  );
  assert.equal(runStillActive({ status: 'failed' }, now), false);
});

test('newTicket leaves out an empty reference list', () => {
  const base = {
    projectId: 'p1',
    title: 'T',
    description: '',
    priority: 'normal' as const,
    status: 'backlog' as const,
  };
  assert.equal('referenceRepos' in newTicket(base, 1), false);
  assert.equal(
    'referenceRepos' in newTicket({ ...base, referenceRepos: [] }, 1),
    false
  );
  assert.deepEqual(
    newTicket({ ...base, referenceRepos: ['acme/web'] }, 1).referenceRepos,
    ['acme/web']
  );
});
