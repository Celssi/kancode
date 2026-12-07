import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { Project, Ticket } from '../../shared/types.ts';
import { commitMessage, conflictContext, ticketPrompt } from './prompt.ts';

const ticket = {
  id: 'abc',
  title: 'Lisää haku',
  description: 'Haku otsikoista.',
  branch: 'kancode/abc-lisaa-haku',
} as Ticket;
const project = {
  repoFullName: 'acme/web',
  defaultBranch: 'main',
  testCommands: ['npm test'],
} as Project;

test('implement prompt has the ticket, branch, checks and prior work', () => {
  const prompt = ticketPrompt({
    ticket,
    project,
    run: { kind: 'implement', context: '' },
    setupLog: '',
    images: ['/tmp/1.png'],
    priorWork: 'PRIOR',
  });
  assert.match(prompt, /^# Ticket: Lisää haku/);
  assert.match(prompt, /branch kancode\/abc-lisaa-haku/);
  assert.match(prompt, /- `npm test`/);
  assert.match(prompt, /1 file\(s\)[\s\S]*- \/tmp\/1\.png/);
  assert.match(prompt, /PRIOR/);
  assert.doesNotMatch(prompt, /CI FAILED/);
});

test('fix_ci prompt carries the CI report instead of prior work', () => {
  const prompt = ticketPrompt({
    ticket,
    project,
    run: { kind: 'fix_ci', context: 'REPORT' },
    setupLog: 'npm ci failed',
    images: [],
    priorWork: 'PRIOR',
  });
  assert.match(prompt, /CI FAILED[\s\S]*REPORT/);
  assert.match(prompt, /Setup output[\s\S]*npm ci failed/);
  assert.doesNotMatch(prompt, /PRIOR/);
});

test('commit messages name the ticket', () => {
  assert.equal(
    commitMessage(ticket, 'implement'),
    'Lisää haku\n\nKancode ticket abc'
  );
  assert.equal(
    commitMessage(ticket, 'fix_ci'),
    'Fix CI: Lisää haku\n\nKancode ticket abc'
  );
});

test('address_review prompt carries the feedback and skips prior work', () => {
  const prompt = ticketPrompt({
    ticket,
    project,
    run: { kind: 'address_review', context: 'Reviewer: lauri\n\nKorjaa nimi.' },
    setupLog: '',
    images: [],
    priorWork: 'PRIOR',
  });
  assert.match(prompt, /a person reviewed it on GitHub/);
  assert.match(prompt, /Korjaa nimi\./);
  assert.doesNotMatch(prompt, /PRIOR/);
  assert.match(
    commitMessage(ticket, 'address_review'),
    /^Address review: Lisää haku/
  );
});

test('resolve_conflicts prompt names the base branch and the files', () => {
  const prompt = ticketPrompt({
    ticket,
    project,
    run: { kind: 'resolve_conflicts', context: conflictContext(['src/a.ts']) },
    setupLog: '',
    images: [],
    priorWork: null,
  });
  assert.match(prompt, /merged origin\/main into the ticket branch/);
  assert.match(prompt, /- `src\/a\.ts`/);
  assert.match(conflictContext([]), /merge was clean/);
});

test('implement prompt carries the assessed or the approved plan', () => {
  const own = ticketPrompt({
    ticket,
    project,
    run: { kind: 'implement', context: '' },
    setupLog: '',
    images: [],
    priorWork: null,
    plan: '- muuta hakua',
  });
  assert.match(own, /within what the owner allows[\s\S]*- muuta hakua/);
  const approved = ticketPrompt({
    ticket,
    project,
    run: { kind: 'implement', context: 'Plan:\n- hyväksytty' },
    setupLog: '',
    images: [],
    priorWork: null,
  });
  assert.match(approved, /owner reviewed your earlier risk assessment/);
  assert.match(approved, /- hyväksytty/);
});

test('the prompt names the project MCP servers', () => {
  const prompt = ticketPrompt({
    ticket,
    project: { ...project, mcpServerNames: ['docs', 'db'] },
    run: { kind: 'implement', context: '' },
    setupLog: '',
    images: [],
    priorWork: null,
  });
  assert.match(prompt, /MCP servers[\s\S]*: docs, db\./);
});

test('the prompt lists reference repos as read-only', () => {
  const prompt = ticketPrompt({
    ticket,
    project,
    run: { kind: 'implement', context: '' },
    setupLog: '',
    images: [],
    priorWork: null,
    references: [
      { repoFullName: 'acme/api', path: '/workspace/references/acme__api' },
    ],
  });
  assert.match(prompt, /- acme\/api: \/workspace\/references\/acme__api/);
  assert.match(prompt, /never edit, commit or run anything in them/);
  assert.match(prompt, /Make every change in acme\/web only/);
  const without = ticketPrompt({
    ticket,
    project,
    run: { kind: 'implement', context: '' },
    setupLog: '',
    images: [],
    priorWork: null,
  });
  assert.doesNotMatch(without, /references/);
});
