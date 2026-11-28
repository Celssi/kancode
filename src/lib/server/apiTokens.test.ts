import { test } from 'node:test';
import assert from 'node:assert/strict';
import { bearerToken, generateToken, hashToken } from './apiTokens.ts';

test('generateToken makes distinct kc_ keys', () => {
  const a = generateToken();
  const b = generateToken();
  assert.match(a, /^kc_[A-Za-z0-9_-]{43}$/);
  assert.notEqual(a, b);
});

test('hashToken is a stable SHA-256', () => {
  assert.equal(hashToken('kc_x'), hashToken('kc_x'));
  assert.match(hashToken('kc_x'), /^[0-9a-f]{64}$/);
  assert.notEqual(hashToken('kc_x'), hashToken('kc_y'));
});

test('bearerToken accepts only a Bearer kc_ key', () => {
  const key = generateToken();
  assert.equal(bearerToken(`Bearer ${key}`), key);
  assert.equal(bearerToken(`bearer ${key}`), null);
  assert.equal(bearerToken('Bearer firebase-id-token'), null);
  assert.equal(bearerToken(null), null);
});
