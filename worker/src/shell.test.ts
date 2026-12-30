import { test } from 'node:test';
import assert from 'node:assert/strict';
import { must } from './shell.ts';

test('must redacts every secret from the command and its output', async () => {
  await assert.rejects(
    must('echo raw-token also-encoded; exit 1', {
      secret: ['raw-token', 'also-encoded'],
    }),
    (error: unknown) => {
      const message = error instanceof Error ? error.message : String(error);
      assert.match(message, /echo \*\*\* \*\*\*/);
      assert.match(message, /\*\*\* \*\*\*/);
      assert.equal(message.includes('raw-token'), false);
      assert.equal(message.includes('also-encoded'), false);
      return true;
    },
  );
});
