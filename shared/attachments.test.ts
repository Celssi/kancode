import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  attachmentType,
  extensionFor,
  formatSize,
  attachmentsForAgent,
  isImage,
} from './attachments.ts';

test('the browser type wins when supported', () => {
  assert.equal(attachmentType('a.png', 'image/png'), 'image/png');
  assert.equal(
    attachmentType('spec.pdf', 'application/pdf'),
    'application/pdf'
  );
  assert.equal(attachmentType('n.md', 'text/x-markdown'), 'text/markdown');
});

test('untyped files are typed by extension', () => {
  assert.equal(attachmentType('server.log', ''), 'text/plain');
  assert.equal(
    attachmentType('ci.yml', 'application/octet-stream'),
    'text/yaml'
  );
  assert.equal(attachmentType('README.MD', ''), 'text/markdown');
});

test('unsupported files are refused', () => {
  assert.equal(attachmentType('app.exe', 'application/x-msdownload'), null);
  assert.equal(attachmentType('archive.zip', ''), null);
  assert.equal(attachmentType('fake.png', 'application/zip'), null);
});

test('extensions and image detection', () => {
  assert.equal(extensionFor('image/jpeg'), 'jpg');
  assert.equal(extensionFor('text/plain'), 'txt');
  assert.equal(extensionFor('application/zip'), null);
  assert.equal(isImage('image/gif'), true);
  assert.equal(isImage('application/pdf'), false);
});

test('attachmentsForAgent drops images for ollama only', () => {
  const list = [
    { contentType: 'image/png' },
    { contentType: 'application/pdf' },
  ];
  assert.deepEqual(attachmentsForAgent(list, 'anthropic').attachments, list);
  const ollama = attachmentsForAgent(list, 'ollama');
  assert.equal(ollama.skippedImages, 1);
  assert.equal(ollama.attachments.length, 1);
  assert.equal(ollama.attachments[0]!.contentType, 'application/pdf');
});

test('sizes read in Finnish units', () => {
  assert.equal(formatSize(300), '1 kt');
  assert.equal(formatSize(12 * 1024), '12 kt');
  assert.equal(formatSize(1.4 * 1024 * 1024), '1,4 Mt');
});
