import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { Ticket } from '../../../shared/types.ts';
import { formatProject, formatTicket, formatTicketLine } from './mcpFormat.ts';

const ticket = {
  id: 't1',
  projectId: 'p1',
  title: 'Lisää haku',
  description: 'Haku otsikoista.',
  status: 'needs_approval',
  priority: 'high',
  order: 0,
  branch: null,
  prUrl: null,
  prNumber: null,
  ciState: 'none',
  attempts: 1,
  currentRunId: null,
  createdAt: 0,
  updatedAt: 0,
  risk: {
    level: 'high',
    summary: 'Koskee hakuindeksiä.',
    factors: ['Indeksin muutos'],
    plan: '- vaihe',
    assessedAt: 0,
    runId: 'r1',
    decision: null,
    decidedAt: null,
  },
} satisfies Ticket;

test('formatProject and formatTicketLine', () => {
  assert.equal(
    formatProject({ id: 'p1', name: 'web', repoFullName: 'acme/web' }),
    '- web (acme/web) · id p1'
  );
  assert.equal(
    formatTicketLine({ ...ticket, prNumber: 7 }),
    '- [needs_approval] Lisää haku · high · PR #7 · id t1'
  );
  assert.equal(
    formatTicketLine({ ...ticket, priority: 'normal' }),
    '- [needs_approval] Lisää haku · id t1'
  );
});

test('formatTicket includes risk, the latest run and the conversation', () => {
  const text = formatTicket(ticket, [{ author: 'agent', body: 'Kysymys?' }], {
    kind: 'implement',
    status: 'needs_approval',
    summary: 'Odottaa.',
    error: null,
    costUsd: 0.4,
  });
  assert.match(text, /^# Lisää haku/);
  assert.match(
    text,
    /## Risk: high\nKoskee hakuindeksiä\.[\s\S]*- Indeksin muutos/
  );
  assert.match(
    text,
    /## Latest run: implement, needs_approval, \$0\.40\nOdottaa\./
  );
  assert.match(text, /## Conversation\nagent: Kysymys\?/);
});
