import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { issueFamilyStreamTicket, verifyFamilyStreamTicket } from '../src/platform/family-stream-ticket.js';

test('stream tickets are scoped, expiring, and cannot serve as API access tokens', async () => {
  const secret = 'synthetic-secret-at-least-32-bytes';
  const userId = randomUUID(), albumId = randomUUID(), trackId = randomUUID();
  const now = 1800000000000;
  const ticket = issueFamilyStreamTicket(secret, { userId, albumId, trackId, codec: 'aac' }, now);
  assert.deepEqual(verifyFamilyStreamTicket(secret, ticket, albumId, trackId, now), { id: userId, codec: 'aac' });
  assert.throws(() => verifyFamilyStreamTicket(secret, ticket, randomUUID(), trackId, now), e => e.code === 'not_found');
  assert.throws(() => verifyFamilyStreamTicket(secret, ticket, albumId, randomUUID(), now), e => e.code === 'not_found');
  assert.throws(() => verifyFamilyStreamTicket('different-secret', ticket, albumId, trackId, now), e => e.code === 'not_found');
  assert.throws(() => verifyFamilyStreamTicket(secret, ticket, albumId, trackId, now + 900000), e => e.code === 'not_found');
  assert.throws(() => verifyFamilyStreamTicket(secret, ticket + 'x', albumId, trackId, now), e => e.code === 'not_found');
  const { verifyAccessToken } = await import('../src/platform/auth-crypto.js');
  assert.equal(verifyAccessToken(ticket, secret, now), null);
});
