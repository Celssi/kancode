import { test } from 'node:test';
import assert from 'node:assert/strict';
import { STALE_RUN_MS } from '../../shared/types.ts';
import {
  heartbeatIntervalMs,
  runOwnership,
  terminateAction,
} from './ownership.ts';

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

test('SIGTERM fails only a running run', () => {
  assert.equal(terminateAction('running'), 'fail');
});

test('SIGTERM lets a finished run complete its follow-up work', () => {
  for (const status of ['succeeded', 'needs_input', 'needs_approval']) {
    assert.equal(terminateAction(status), 'follow_up');
  }
});

test('SIGTERM after a cancel exits without writing', () => {
  for (const status of ['failed', 'queued', undefined]) {
    assert.equal(terminateAction(status), 'exit');
  }
});

test('the heartbeat beats once a minute by default', () => {
  assert.equal(heartbeatIntervalMs({}), 60_000);
});

test('the heartbeat stays well inside the dead-run limit', () => {
  for (const raw of ['1', '30000', '3600000', 'x']) {
    const ms = heartbeatIntervalMs({ KANCODE_LIVE_METRICS_INTERVAL_MS: raw });
    assert.ok(ms >= 15_000, raw);
    assert.ok(ms * 3 <= STALE_RUN_MS, raw);
  }
});
