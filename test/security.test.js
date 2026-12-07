const test = require('node:test');
const assert = require('node:assert/strict');
const {
  SESSION_TTL_SECONDS,
  createSessionToken,
  hashPassword,
  isInServiceArea,
  readSessionToken,
  verifyPassword
} = require('../lib/security');

test('password hashes verify without storing the original password', async () => {
  const password = 'aqua-password-123';
  const hash = await hashPassword(password);

  assert.notEqual(hash, password);
  assert.equal(await verifyPassword(password, hash), true);
  assert.equal(await verifyPassword('wrong-password', hash), false);
});

test('signed sessions reject tampering and expired tokens', () => {
  const secret = 'test-secret';
  const now = 1_800_000_000_000;
  const token = createSessionToken('customer-123', secret, now);

  assert.equal(readSessionToken(token, secret, now).sub, 'customer-123');
  assert.equal(readSessionToken(`${token}x`, secret, now), null);
  assert.equal(readSessionToken(token, secret, now + SESSION_TTL_SECONDS * 1000), null);
  assert.equal(readSessionToken('not-a-token', secret, now), null);
});

test('service-area validation recognizes configured districts', () => {
  assert.equal(isInServiceArea('Legarda Street, Sampaloc, Manila'), true);
  assert.equal(isInServiceArea('Quezon City'), false);
});
