import assert from 'node:assert/strict';
import test from 'node:test';
import { extractJsonFromText } from './structuredOutput.ts';

test('extractJsonFromText parses raw JSON', () => {
  const value = extractJsonFromText(
    '{"title":"Tee x","description":"## Tavoite","priority":"high"}'
  );
  assert.equal((value as { title: string }).title, 'Tee x');
});

test('extractJsonFromText parses fenced JSON', () => {
  const value = extractJsonFromText(
    'Here:\n```json\n{"title":"A","description":"b","priority":"normal"}\n```'
  );
  assert.equal((value as { priority: string }).priority, 'normal');
});

test('extractJsonFromText finds embedded object', () => {
  const value = extractJsonFromText(
    'Selitys\n{"title":"A","description":"b","priority":"low"}\nLisää'
  );
  assert.equal((value as { priority: string }).priority, 'low');
});
