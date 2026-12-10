import { test } from 'node:test';
import assert from 'node:assert/strict';
import { runOwnership } from './ownership.ts';

test('a running run owns itself and the ticket that points at it', () => {
  assert.deepEqual(
    runOwnership({ runStatus: 'running', ticketCurrentRunId: 'r1' }, 'r1'),
    { run: true, ticket: true }
  );
});

test('a newer run on the ticket leaves only the run', () => {
  assert.deepEqual(
    runOwnership({ runStatus: 'running', ticketCurrentRunId: 'r2' }, 'r1'),
    { run: true, ticket: false }
  );
  assert.deepEqual(
    runOwnership({ runStatus: 'running', ticketCurrentRunId: null }, 'r1'),
    { run: true, ticket: false }
  );
});

test('a cancelled, failed or finished run owns nothing', () => {
  for (const runStatus of ['failed', 'succeeded', 'queued', undefined]) {
    assert.deepEqual(
      runOwnership({ runStatus, ticketCurrentRunId: 'r1' }, 'r1'),
      { run: false, ticket: false }
    );
  }
});
