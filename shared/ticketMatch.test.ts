import assert from 'node:assert/strict';
import { test } from 'node:test';
import { pickEventTicket, type MatchCandidate } from './ticketMatch.ts';

/** A split chain as it was when part 1's PR #12 merged and part 2 started. */
const chain: MatchCandidate[] = [
  { id: 'part2', status: 'in_progress', prNumber: null },
  {
    id: 'parent',
    status: 'backlog',
    prNumber: 12,
    splitIntoTicketIds: ['part1', 'part2', 'part3'],
  },
  { id: 'part3', status: 'todo', prNumber: null },
  { id: 'part1', status: 'done', prNumber: 12 },
];

test('a merged PR belongs to the part that owns it, not the next part', () => {
  assert.equal(pickEventTicket(chain, 12), 'part1');
  assert.equal(pickEventTicket(chain, 99), null);
});

test('a shared branch picks the part with an open PR, or nothing', () => {
  // part1's PR is merged; no part has an open PR, so no guess.
  assert.equal(pickEventTicket(chain), null);
  const reviewing = chain.map(ticket =>
    ticket.id === 'part2'
      ? { ...ticket, status: 'review' as const, prNumber: 13 }
      : ticket
  );
  assert.equal(pickEventTicket(reviewing), 'part2');
  const noPulls = chain.map(ticket => ({ ...ticket, prNumber: null }));
  assert.equal(pickEventTicket(noPulls), null);
});

test('a branch with one ticket is that ticket', () => {
  assert.equal(
    pickEventTicket([{ id: 'solo', status: 'in_progress', prNumber: null }]),
    'solo'
  );
  assert.equal(pickEventTicket([]), null);
});
