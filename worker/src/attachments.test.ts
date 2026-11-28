import { test } from 'node:test';
import assert from 'node:assert/strict';
import { attachmentFileName } from './attachments.ts';

test('local names keep order, a safe name and the stored extension', () => {
  assert.equal(
    attachmentFileName({ name: 'Näyttö kuva 1.png', path: 't/a.png' }, 0),
    '1-Naytto-kuva-1.png'
  );
  assert.equal(
    attachmentFileName({ name: 'server.log', path: 't/b.txt' }, 2),
    '3-server.txt'
  );
  assert.equal(
    attachmentFileName({ name: '', path: 't/c.pdf' }, 1),
    '2-liite.pdf'
  );
});
