import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { Ticket } from '@shared/types';
import {
  COLUMNS,
  canDrop,
  countBacklog,
  columnOf,
  filterTickets,
  isFiltering,
  NO_FILTER,
  formatDateTime,
  formatShortDateTime,
  hasCardBadges,
  isQueued,
  testGateVisible,
  repoLabel,
  sortTickets,
  timeAgo,
  type ColumnDef,
} from './board.ts';

function ticket(patch: Partial<Ticket> = {}): Ticket {
  return {
    id: 't1',
    projectId: 'p1',
    title: 'Tiketti',
    description: '',
    status: 'backlog',
    priority: 'normal',
    order: 0,
    branch: null,
    prNumber: null,
    prUrl: null,
    ciState: 'none',
    currentRunId: null,
    attempts: 0,
    createdAt: 0,
    updatedAt: 0,
    ...patch,
  } as Ticket;
}

const ids = (list: Ticket[]) => list.map(t => t.id);

function column(id: ColumnDef['id']): ColumnDef {
  const found = COLUMNS.find(c => c.id === id);
  assert.ok(found);
  return found;
}

test('columnOf groups agent states into one column', () => {
  assert.equal(columnOf('in_progress').id, 'agent');
  assert.equal(columnOf('needs_input').id, 'agent');
  assert.equal(columnOf('failed').id, 'agent');
  assert.equal(columnOf('todo').id, 'todo');
  assert.equal(columnOf('done').id, 'done');
});

test('sortTickets: priority then order; Done by latest update', () => {
  const a = ticket({ id: 'a', priority: 'low', order: 1, updatedAt: 3 });
  const b = ticket({ id: 'b', priority: 'high', order: 2, updatedAt: 1 });
  const c = ticket({ id: 'c', priority: 'high', order: 1, updatedAt: 2 });
  assert.deepEqual(ids(sortTickets([a, b, c], 'backlog')), ['c', 'b', 'a']);
  assert.deepEqual(ids(sortTickets([a, b, c], 'done')), ['a', 'c', 'b']);
});

test('sortTickets does not mutate its input', () => {
  const list = [ticket({ id: 'x', order: 2 }), ticket({ id: 'y', order: 1 })];
  sortTickets(list, 'backlog');
  assert.deepEqual(ids(list), ['x', 'y']);
});

test('isQueued: Todo with a run', () => {
  assert.equal(isQueued(ticket({ status: 'todo', currentRunId: 'r' })), true);
  assert.equal(isQueued(ticket({ status: 'todo' })), false);
  assert.equal(
    isQueued(ticket({ status: 'in_progress', currentRunId: 'r' })),
    false
  );
});

test('canDrop: users move tickets between backlog, todo and done only', () => {
  const backlog = ticket({ status: 'backlog' });
  assert.equal(canDrop(backlog, column('todo')), true);
  assert.equal(canDrop(backlog, column('done')), true);
  assert.equal(canDrop(backlog, column('backlog')), false);
  assert.equal(canDrop(backlog, column('agent')), false);
  assert.equal(canDrop(backlog, column('review')), false);
  assert.equal(canDrop(ticket({ status: 'failed' }), column('todo')), true);
});

test('canDrop: active and queued tickets stay put', () => {
  for (const status of ['in_progress', 'needs_input'] as const) {
    assert.equal(canDrop(ticket({ status }), column('backlog')), false);
  }
  const queued = ticket({ status: 'todo', currentRunId: 'r' });
  assert.equal(canDrop(queued, column('backlog')), false);
});

test('canDrop: the all projects board keeps a ticket in its project', () => {
  const other = ticket({ projectId: 'p2' });
  const shown = new Set(['p1']);
  assert.equal(canDrop(other, column('todo'), shown), false);
  // With the ticket's own project on the board it is an ordinary move.
  const both = new Set(['p1', 'p2']);
  assert.equal(canDrop(ticket(), column('todo'), both), true);
  assert.equal(canDrop(other, column('todo'), both), true);
  // Without any project on the board, nothing is draggable.
  assert.equal(canDrop(other, column('todo'), new Set()), false);
});

test('timeAgo in Finnish', () => {
  const now = Date.UTC(2026, 10, 27, 12, 0, 0);
  assert.equal(timeAgo(now - 30_000, now), 'juuri nyt');
  assert.equal(timeAgo(now - 5 * 60_000, now), '5 min sitten');
  assert.equal(timeAgo(now - 3 * 3_600_000, now), '3 h sitten');
  assert.equal(timeAgo(now - 2 * 86_400_000, now), '2 pv sitten');
  assert.equal(timeAgo(now - 10 * 86_400_000, now), '17.11.');
  assert.equal(timeAgo(now + 60_000, now), 'juuri nyt');
});

test('formatDateTime uses Finnish time regardless of the machine', () => {
  // 22.30 UTC is already the next day in Helsinki (UTC+2 in winter).
  const ts = Date.UTC(2026, 10, 27, 22, 30);
  assert.match(formatDateTime(ts), /^28\.11\.2026.*0?0[.:]30/);
});

test('formatShortDateTime leaves out the year, in Finnish time', () => {
  const ts = Date.UTC(2026, 10, 27, 22, 30);
  assert.match(formatShortDateTime(ts), /^28\.11\..*0?0[.:]30$/);
});

test('filterTickets matches every word, ignoring case and diacritics', () => {
  const list = [
    ticket({
      id: 'a',
      title: 'Lisää hakukenttä',
      description: 'Taulun yläpalkkiin',
    }),
    ticket({ id: 'b', title: 'Korjaa kirjautuminen', priority: 'high' }),
  ];
  assert.deepEqual(
    ids(filterTickets(list, { query: 'LISAA', priorities: [] })),
    ['a']
  );
  assert.deepEqual(
    ids(filterTickets(list, { query: 'haku ylapalkki', priorities: [] })),
    ['a']
  );
  assert.deepEqual(
    ids(filterTickets(list, { query: 'haku kirjautuminen', priorities: [] })),
    []
  );
  assert.deepEqual(
    ids(filterTickets(list, { query: '', priorities: ['high'] })),
    ['b']
  );
  assert.deepEqual(ids(filterTickets(list, NO_FILTER)), ['a', 'b']);
});

test('isFiltering ignores blank search text', () => {
  assert.equal(isFiltering({ query: '  ', priorities: [] }), false);
  assert.equal(isFiltering({ query: 'x', priorities: [] }), true);
  assert.equal(isFiltering({ query: '', priorities: ['low'] }), true);
});

test('countBacklog counts only backlog tickets, per project', () => {
  const counts = countBacklog([
    ticket({ id: 'a', projectId: 'p1' }),
    ticket({ id: 'b', projectId: 'p1' }),
    ticket({ id: 'c', projectId: 'p2' }),
    ticket({ id: 'd', projectId: 'p2', status: 'todo' }),
    ticket({ id: 'e', projectId: 'p3', status: 'done' }),
  ]);
  assert.equal(counts.get('p1'), 2);
  assert.equal(counts.get('p2'), 1);
  assert.equal(counts.has('p3'), false);
});

test('repoLabel shows the backlog count, zero included', () => {
  const counts = new Map([['p1', 5]]);
  assert.equal(repoLabel('Celssi/kancode', 'p1', counts), 'Celssi/kancode (5)');
  assert.equal(repoLabel('Celssi/muu', 'p2', counts), 'Celssi/muu (0)');
  assert.equal(repoLabel('Celssi/kancode', 'p1', null), 'Celssi/kancode');
});

test('hasCardBadges: a plain ticket has none, so the age sits beside the title', () => {
  assert.equal(hasCardBadges(ticket()), false);
  assert.equal(hasCardBadges(ticket({ status: 'todo' })), false);
  assert.equal(hasCardBadges(ticket({ status: 'done' })), false);
  const deploy = {
    state: 'pending',
    sha: 's',
    mergedAt: 1,
    finishedAt: null,
  } as const;
  assert.equal(hasCardBadges(ticket({ status: 'done', deploy })), true);
  assert.equal(
    hasCardBadges(ticket({ status: 'review', ciState: 'pending' })),
    false
  );
  assert.equal(
    hasCardBadges(ticket({ risk: { level: 'medium' } } as Partial<Ticket>)),
    false
  );
});

test('hasCardBadges: every badge the card can show counts', () => {
  const withBadge: Partial<Ticket>[] = [
    { status: 'todo', currentRunId: 'r1' },
    { status: 'todo', blockedBy: ['t2'] },
    { status: 'in_progress' },
    { status: 'needs_input' },
    { status: 'needs_approval' },
    { status: 'failed' },
    { status: 'review', prNumber: 7 },
    { risk: { level: 'high' } } as Partial<Ticket>,
    { status: 'review', review: { blocking: true } } as Partial<Ticket>,
    {
      status: 'review',
      testGateHold: {
        reason: 'Testit muuttuivat.',
        files: ['src/a.test.ts'],
        skips: [],
      },
    },
    { attachments: [{}] } as Partial<Ticket>,
    { referenceRepos: ['Celssi/paperi'] },
  ];
  for (const patch of withBadge) {
    assert.equal(hasCardBadges(ticket(patch)), true, JSON.stringify(patch));
  }
  assert.equal(
    hasCardBadges(
      ticket({ status: 'done', risk: { level: 'critical' } } as Partial<Ticket>)
    ),
    false
  );
});

test('testGateVisible shows a real hold and hides it once the ticket is done', () => {
  const hold = {
    reason: 'Testit muuttuivat.',
    files: ['src/a.test.ts'],
    skips: [],
  };
  assert.equal(
    testGateVisible(ticket({ status: 'review', testGateHold: hold })),
    true
  );
  assert.equal(
    testGateVisible(ticket({ status: 'done', testGateHold: hold })),
    false
  );
  assert.equal(
    testGateVisible(
      ticket({
        status: 'review',
        testGateHold: { reason: '', files: [], skips: [] },
      })
    ),
    false
  );
});
