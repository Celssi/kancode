import assert from 'node:assert/strict';
import { test } from 'node:test';
import { agentRules } from './agent.ts';

test('ollama implementer is told to keep Bash arguments short', () => {
  const rules = agentRules('ollama', 'NOTES');
  assert.match(rules, /Write and Edit/);
  assert.match(rules, /no heredocs/);
  assert.match(rules, /NOTES/);
  assert.match(rules, /targeted checks/);
});

test('cloud implementer does not get the local Bash rule', () => {
  const rules = agentRules('anthropic', 'NOTES');
  assert.doesNotMatch(rules, /heredoc/);
  assert.match(rules, /NOTES/);
});
