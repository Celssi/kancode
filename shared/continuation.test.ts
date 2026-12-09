import assert from 'node:assert/strict';
import { test } from 'node:test';
import { continuationEnqueueOptions } from './continuation.ts';
import type { TicketRisk } from './types.ts';

const risk: TicketRisk = {
  level: 'low',
  summary: 'ok',
  factors: [],
  plan: 'plan',
  assessedAt: 1,
  runId: 'r',
  decision: null,
  decidedAt: null,
};

test('continuation keeps risk and does not restart', () => {
  const o = continuationEnqueueOptions({ risk } as never, 'retry ctx');
  assert.equal(o.restart, false);
  assert.equal(o.countsAttempt, false);
  assert.equal(o.kind, 'implement');
  assert.equal(o.context, 'retry ctx');
  assert.equal(o.riskApproved, undefined);
});

test('continuation sets riskApproved after owner approval', () => {
  const o = continuationEnqueueOptions({
    risk: { ...risk, decision: 'approved' },
  } as never);
  assert.equal(o.riskApproved, true);
});

test('continuation keeps riskApproved from the prior run flag', () => {
  const o = continuationEnqueueOptions({ risk } as never, undefined, {
    priorRunRiskApproved: true,
  });
  assert.equal(o.riskApproved, true);
});
