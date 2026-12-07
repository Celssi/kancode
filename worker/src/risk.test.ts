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
  const none = { risk: null };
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
});

test('shouldAssess: a resume re-assesses only if no assessment was made', () => {
  const on = { riskThreshold: 'medium' } as const;
  assert.equal(shouldAssess({ kind: 'resume' }, on, { risk: null }), true);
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
  assert.equal(shouldAssess({ kind: 'resume' }, on, { risk }), false);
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
});

test('riskPrompt lists the reference repos', () => {
  const prompt = riskPrompt({
    ticket: { title: 'Haku', description: 'Mallia @acme/api', branch: 'b' },
    project: { repoFullName: 'acme/web', defaultBranch: 'main' },
    context: '',
    images: [],
    references: [{ repoFullName: 'acme/api', path: '/w/references/acme__api' }],
  });
  assert.match(prompt, /- acme\/api: \/w\/references\/acme__api/);
  assert.match(prompt, /change in acme\/web only/);
});
