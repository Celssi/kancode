import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ollamaModelNames, runnerProblems } from './presence.ts';

test('ollamaModelNames reads, dedupes and sorts names', () => {
  assert.deepEqual(
    ollamaModelNames({
      models: [{ name: 'qwen:b' }, { name: 'llama:a' }, { name: 'qwen:b' }, {}],
    }),
    ['llama:a', 'qwen:b']
  );
  assert.deepEqual(ollamaModelNames(null), []);
  assert.deepEqual(ollamaModelNames({ models: 'x' }), []);
});

test('runnerProblems: Ollama down or the model missing blocks claims', () => {
  const model = 'qwen4:latest';
  assert.deepEqual(runnerProblems({ reachable: false, models: [], model }), [
    'Ollama ei vastaa.',
  ]);
  assert.equal(
    runnerProblems({
      reachable: true,
      models: ['nomic-embed-text:latest'],
      model,
    }).length,
    1
  );
  assert.deepEqual(
    runnerProblems({
      reachable: true,
      models: ['qwen4:latest'],
      model: 'qwen4',
    }),
    []
  );
});
