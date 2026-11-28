import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createsCycle, isWaiting, pendingBlockers } from './dependencies.ts';
import type { Ticket } from './types.ts';

type Node = Pick<Ticket, 'id' | 'status' | 'blockedBy'>;
const map = (...nodes: Node[]) => new Map(nodes.map(n => [n.id, n]));

test('only unfinished, existing blockers are pending', () => {
  const byId = map({ id: 'a', status: 'done' }, { id: 'b', status: 'review' });
  const pending = pendingBlockers({ blockedBy: ['a', 'b', 'gone'] }, byId);
  assert.deepEqual(
    pending.map(t => t.id),
    ['b']
  );
  assert.deepEqual(pendingBlockers({}, byId), []);
});

test('a loop through other tickets is a cycle', () => {
  const byId = map(
    { id: 'a', status: 'todo', blockedBy: ['b'] },
    { id: 'b', status: 'todo', blockedBy: ['c'] },
    { id: 'c', status: 'todo' }
  );
  assert.equal(createsCycle('c', ['a'], byId), true);
  assert.equal(createsCycle('c', ['c'], byId), true);
  assert.equal(createsCycle('a', ['c'], byId), false);
  assert.equal(createsCycle('d', ['a', 'b'], byId), false);
});

test('a ticket in Todo without a run waits for its blockers', () => {
  assert.equal(
    isWaiting({ status: 'todo', currentRunId: null, blockedBy: ['a'] }),
    true
  );
  assert.equal(
    isWaiting({ status: 'todo', currentRunId: 'r', blockedBy: ['a'] }),
    false
  );
  assert.equal(
    isWaiting({ status: 'todo', currentRunId: null, blockedBy: [] }),
    false
  );
  assert.equal(
    isWaiting({ status: 'backlog', currentRunId: null, blockedBy: ['a'] }),
    false
  );
});
