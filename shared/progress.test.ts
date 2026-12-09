import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ticketProgress } from './progress.ts';
function ticket(
  over: Partial<Parameters<typeof ticketProgress>[0]> = {}
): Parameters<typeof ticketProgress>[0] {
  return {
    status: 'backlog',
    prNumber: null,
    ciState: 'none',
    deploy: null,
    createdAt: 10,
    ...over,
  };
}

const states = (t: Parameters<typeof ticketProgress>[0]) =>
  ticketProgress(t).map(step => step.state);

test('ticketProgress: the steps from planning to deploy', () => {
  assert.deepEqual(
    ticketProgress(ticket()).map(step => step.label),
    ['Suunniteltu', 'Työn alla', 'PR & CI', 'Mergetty', 'Deploy']
  );
  assert.deepEqual(states(ticket()), [
    'current',
    'upcoming',
    'upcoming',
    'upcoming',
    'upcoming',
  ]);
  assert.equal(ticketProgress(ticket())[0]?.at, 10);
});

test('ticketProgress: work and its waits', () => {
  assert.deepEqual(states(ticket({ status: 'in_progress' })), [
    'done',
    'current',
    'upcoming',
    'upcoming',
    'upcoming',
  ]);
  assert.equal(
    ticketProgress(ticket({ status: 'needs_input' }))[1]?.detail,
    'Agentti kysyy'
  );
  assert.equal(
    ticketProgress(ticket({ status: 'needs_approval' }))[1]?.detail,
    'Odottaa lupaa'
  );
});

test('ticketProgress: review shows the CI state', () => {
  const steps = ticketProgress(
    ticket({ status: 'review', prNumber: 4, ciState: 'pending' })
  );
  assert.equal(steps[2]?.state, 'current');
  assert.equal(steps[2]?.detail, 'CI käynnissä');
});

test('ticketProgress: a failure stops at the step it happened in', () => {
  assert.equal(states(ticket({ status: 'failed' }))[1], 'failed');
  const withPr = states(
    ticket({ status: 'failed', prNumber: 4, ciState: 'failure' })
  );
  assert.deepEqual(withPr, ['done', 'done', 'failed', 'upcoming', 'upcoming']);
});

test('ticketProgress: a merged ticket waits for and then shows its deploy', () => {
  const pending = ticketProgress(
    ticket({
      status: 'done',
      prNumber: 4,
      deploy: { state: 'pending', sha: 's', mergedAt: 100, finishedAt: null },
    })
  );
  assert.deepEqual(
    pending.map(step => step.state),
    ['done', 'done', 'done', 'done', 'current']
  );
  assert.equal(pending[3]?.at, 100);
  assert.equal(pending[4]?.detail, 'Käynnissä');
  assert.equal(pending[4]?.at, null);

  const deployed = ticketProgress(
    ticket({
      status: 'done',
      prNumber: 4,
      deploy: { state: 'success', sha: 's', mergedAt: 100, finishedAt: 400 },
    })
  );
  assert.equal(deployed[4]?.state, 'done');
  assert.equal(deployed[4]?.detail, 'Valmis');
  assert.equal(deployed[4]?.at, 400);

  const failed = ticketProgress(
    ticket({
      status: 'done',
      prNumber: 4,
      deploy: { state: 'failure', sha: 's', mergedAt: 100, finishedAt: 400 },
    })
  );
  assert.equal(failed[4]?.state, 'failed');
  assert.equal(failed[4]?.detail, 'Epäonnistui');
});

test('ticketProgress: done without a recorded deploy has no deploy data', () => {
  const steps = ticketProgress(ticket({ status: 'done', prNumber: 4 }));
  assert.deepEqual(
    steps.map(step => step.state),
    ['done', 'done', 'done', 'done', 'skipped']
  );
  assert.equal(steps[4]?.detail, 'Ei tietoa');
});

test('ticketProgress: todo with a queued run is already under work', () => {
  const steps = ticketProgress(
    ticket({
      status: 'todo',
      activeRun: {
        status: 'queued',
        phase: 'starting',
        summary: '',
      },
    })
  );
  assert.equal(steps[1]?.state, 'current');
  assert.equal(steps[1]?.detail, 'Jonossa käynnistykseen');
});

test('ticketProgress: a reopened ticket ignores its old deploy', () => {
  const steps = ticketProgress(
    ticket({
      status: 'todo',
      deploy: { state: 'success', sha: 's', mergedAt: 100, finishedAt: 400 },
    })
  );
  assert.equal(steps[0]?.state, 'current');
  assert.equal(steps[4]?.state, 'upcoming');
  assert.equal(steps[4]?.detail, null);
});
