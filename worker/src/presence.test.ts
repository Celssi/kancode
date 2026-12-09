import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ollamaModelNames } from './presence.ts';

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
