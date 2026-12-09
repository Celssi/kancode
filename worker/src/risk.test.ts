import { test } from 'node:test';
import assert from 'node:assert/strict';
import { needsApproval, type TicketRisk } from '../../shared/types.ts';
import { riskPrompt, shouldAssess } from './risk.ts';

test('needsApproval compares the level with the threshold', () => {
  assert.equal(needsApproval('high', 'high'), true);
  assert.equal(needsApproval('critical', 'high'), true);
  assert.equal(needsApproval('medium', 'high'), false);
  assert.equal(needsApproval('low', 'low'), true);
  assert.equal(needsApproval('critical', 'off'), false);
  // A project without the setting uses the default, high.
  assert.equal(needsApproval('high', undefined), true);
  assert.equal(needsApproval('medium', null), false);
});

test('shouldAssess: fresh implementations, unless approved or off', () => {
  const on = { riskThreshold: 'high' } as const;
  const none = {
    risk: null,
    splitFromTicketId: undefined,
    blockedBy: undefined,
  };
  assert.equal(shouldAssess({ kind: 'implement' }, on, none), true);
  assert.equal(shouldAssess({ kind: 'implement' }, {}, none), true);
  assert.equal(
    shouldAssess({ kind: 'implement', riskApproved: true }, on, none),
    false
  );
  assert.equal(
    shouldAssess({ kind: 'implement' }, { riskThreshold: 'off' }, none),
    false
  );
  for (const kind of [
    'fix_ci',
    'address_review',
    'resolve_conflicts',
  ] as const) {
    assert.equal(shouldAssess({ kind }, on, none), false);
  }
  const risk: TicketRisk = {
    level: 'low',
    summary: 'ok',
    factors: [],
    plan: 'do it',
    assessedAt: 1,
    runId: 'r',
    decision: null,
    decidedAt: null,
  };
  assert.equal(
    shouldAssess({ kind: 'implement' }, on, {
      risk,
      splitFromTicketId: undefined,
      blockedBy: undefined,
    }),
    false
  );
});

test('shouldAssess: split second part skips when parent has no risk', () => {
  const on = { riskThreshold: 'high' } as const;
  assert.equal(
    shouldAssess(
      { kind: 'implement' },
      on,
      { risk: null, splitFromTicketId: 'parent', blockedBy: ['other'] },
      { risk: null }
    ),
    false
  );
});

test('shouldAssess: a resume re-assesses only if no assessment was made', () => {
  const on = { riskThreshold: 'medium' } as const;
  assert.equal(
    shouldAssess({ kind: 'resume' }, on, {
      risk: null,
      splitFromTicketId: undefined,
      blockedBy: undefined,
    }),
    true
  );
  const risk: TicketRisk = {
    level: 'low',
    summary: '',
    factors: [],
    plan: '',
    assessedAt: 1,
    runId: 'r',
    decision: null,
    decidedAt: null,
  };
  assert.equal(
    shouldAssess({ kind: 'resume' }, on, {
      risk,
      splitFromTicketId: undefined,
      blockedBy: undefined,
    }),
    false
  );
});

test('riskPrompt asks for a plan and forbids edits', () => {
  const prompt = riskPrompt({
    ticket: {
      title: 'Poista vanhat käyttäjät',
      description: 'Siivous.',
      branch: 'kancode/x',
    },
    project: { repoFullName: 'acme/web', defaultBranch: 'main' },
    context: 'user: Vain yli 2 v vanhat.',
    images: [],
  });
  assert.match(prompt, /^# Ticket: Poista vanhat käyttäjät/);
  assert.match(prompt, /Do NOT edit any files/);
  assert.match(prompt, /submit_risk/);
  assert.match(prompt, /Vain yli 2 v vanhat/);
  assert.doesNotMatch(prompt, /Reference repositories/);
  assert.doesNotMatch(prompt, /`parts`/);
});

test('riskPrompt offers splitting only when allowed', () => {
  const prompt = riskPrompt({
    ticket: { title: 'Iso uudistus', description: '', branch: 'kancode/x' },
    project: { repoFullName: 'acme/web', defaultBranch: 'main' },
    context: '',
    images: [],
    allowSplit: true,
  });
  assert.match(prompt, /should be split/);
  assert.match(prompt, /`parts`/);
});

test('riskPrompt names reference checkouts before the assessment', () => {
  const prompt = riskPrompt({
    ticket: {
      title: 'Poista vanhat käyttäjät',
      description: 'Siivous.',
      branch: 'kancode/x',
    },
    project: { repoFullName: 'acme/web', defaultBranch: 'main' },
    context: '',
    images: [],
    references: [{ repoFullName: 'acme/ui', dir: '/tmp/acme__ui' }],
  });
  assert.match(prompt, /acme\/ui at `\/tmp\/acme__ui`/);
  assert.match(prompt, /Do not edit them/);
});
