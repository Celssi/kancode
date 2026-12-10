import assert from 'node:assert/strict';
import { test } from 'node:test';
import { pinDecision, pinOwnerId } from './runnerPin.ts';
import { normalizeRunnerId } from './runnerId.ts';

test('pinOwnerId: parts follow the parent, ordinary tickets are free', () => {
  assert.equal(pinOwnerId({ splitFromTicketId: 'parent' }), 'parent');
  assert.equal(pinOwnerId({}), null);
});

test('pinDecision pins, keeps, skips and takes over', () => {
  const me = 'mac-a';
  assert.equal(
    pinDecision({ pinned: null, me, pinnedOnline: false }),
    'claim_and_pin'
  );
  assert.equal(pinDecision({ pinned: me, me, pinnedOnline: true }), 'claim');
  assert.equal(
    pinDecision({ pinned: 'mac-b', me, pinnedOnline: true }),
    'skip'
  );
  assert.equal(
    pinDecision({ pinned: 'mac-b', me, pinnedOnline: false }),
    'claim_and_pin'
  );
});

test('normalizeRunnerId makes a safe document id', () => {
  assert.equal(
    normalizeRunnerId('Laurin-MacBook-Pro.local'),
    'laurin-macbook-pro'
  );
  assert.equal(normalizeRunnerId(' Mac Studio / 2 '), 'mac-studio-2');
  assert.equal(normalizeRunnerId('...'), 'local');
});
