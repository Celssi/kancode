import { test } from 'node:test';
import assert from 'node:assert/strict';
import { notificationFor, subscriptionId } from './notify.ts';

const ticket = { id: 't1', title: 'Lisää haku' };

test('notificationFor covers the statuses worth a notification', () => {
  assert.deepEqual(notificationFor(ticket, 'needs_input'), {
    title: 'Agentti kysyy',
    body: 'Lisää haku',
    url: '/?ticket=t1',
    tag: 'ticket-t1',
  });
  assert.equal(
    notificationFor(ticket, 'review')?.title,
    'PR valmis katselmoitavaksi'
  );
  assert.equal(notificationFor(ticket, 'failed')?.title, 'Epäonnistui');
  assert.equal(
    notificationFor(ticket, 'needs_approval')?.title,
    'Riskiarvio odottaa lupaasi'
  );
  assert.equal(notificationFor(ticket, 'done')?.title, 'Valmis');
  assert.equal(notificationFor(ticket, 'in_progress'), null);
  assert.equal(notificationFor(ticket, 'backlog'), null);
});

test('subscriptionId is stable and short', () => {
  const id = subscriptionId('https://push.example.com/abc');
  assert.equal(id, subscriptionId('https://push.example.com/abc'));
  assert.equal(id.length, 64);
});
