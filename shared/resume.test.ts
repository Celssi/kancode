import assert from 'node:assert/strict';
import { test } from 'node:test';
import { continuationNote } from './resume.ts';
import { runStillActive, STALE_RUN_MS } from './types.ts';

test('runStillActive lets a stale running run be replaced', () => {
  const now = 1_000_000;
  assert.equal(runStillActive({ status: 'queued', startedAt: 0 }, now), true);
  assert.equal(
    runStillActive(
      { status: 'running', heartbeatAt: now - 1000, startedAt: 0 },
      now
    ),
    true
  );
  assert.equal(
    runStillActive({ status: 'running', startedAt: now - 1000 }, now),
    true
  );
  assert.equal(
    runStillActive(
      {
        status: 'running',
        heartbeatAt: now - STALE_RUN_MS - 1,
        startedAt: now,
      },
      now
    ),
    false
  );
  assert.equal(
    runStillActive({ status: 'failed', heartbeatAt: now, startedAt: now }, now),
    false
  );
});

test('continuationNote describes an unfinished branch', () => {
  assert.equal(continuationNote({ commitsAhead: 0, previous: null }), null);
  const failed = continuationNote({
    commitsAhead: 2,
    previous: {
      status: 'failed',
      error: 'tests failed',
      summary: 'adding login',
    },
  });
  assert.match(failed ?? '', /unfinished attempt/);
  assert.match(failed ?? '', /adding login/);
  assert.match(failed ?? '', /tests failed/);

  const done = continuationNote({
    commitsAhead: 1,
    previous: { status: 'succeeded', error: null, summary: 'shipped' },
  });
  assert.match(done ?? '', /still needs/);
  assert.doesNotMatch(done ?? '', /unfinished/);

  const bare = continuationNote({
    commitsAhead: 1,
    previous: { status: 'failed', error: '  ', summary: '' },
  });
  assert.match(bare ?? '', /unfinished attempt/);
  assert.doesNotMatch(bare ?? '', /ended with/);
});
