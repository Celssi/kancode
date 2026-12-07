import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  deliver,
  deployNotification,
  notificationFor,
  subscriptionId,
} from './notify.ts';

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

test('deployNotification opens the ticket and replaces its earlier one', () => {
  assert.deepEqual(deployNotification(ticket, 'success'), {
    title: 'Deploy valmis',
    body: 'Lisää haku',
    url: '/?ticket=t1',
    tag: 'ticket-t1',
  });
  assert.equal(
    deployNotification(ticket, 'failure')?.title,
    'Deploy epäonnistui'
  );
  assert.equal(deployNotification(ticket, 'pending'), null);
});

test('deliver sends to every subscription and sorts out the failures', async () => {
  const sent: string[] = [];
  const errorFor: Record<string, { statusCode: number }> = {
    gone: { statusCode: 410 },
    missing: { statusCode: 404 },
    broken: { statusCode: 500 },
  };
  const result = await deliver(
    ['ok1', 'gone', 'missing', 'broken', 'ok2'],
    async endpoint => {
      const error = errorFor[endpoint];
      if (error) throw error;
      sent.push(endpoint);
    }
  );
  assert.deepEqual(sent.toSorted(), ['ok1', 'ok2']);
  assert.equal(result.sent, 2);
  assert.deepEqual(result.expired.toSorted(), ['gone', 'missing']);
  assert.equal(result.failed, 1);
});

test('deliver with no subscriptions sends nothing', async () => {
  let calls = 0;
  const result = await deliver([], async () => {
    calls++;
  });
  assert.equal(calls, 0);
  assert.deepEqual(result, { sent: 0, expired: [], failed: 0 });
});
