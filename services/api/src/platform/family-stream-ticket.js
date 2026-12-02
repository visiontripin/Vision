// @ts-check
// Narrow, short-lived audio tickets are not access tokens. Never log them.
import { createHmac, timingSafeEqual } from 'node:crypto';
import { PlatformAuthError } from './auth-crypto.js';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const TTL_SECONDS = 15 * 60;
const signature = (secret, body) => createHmac('sha256', secret).update('vision-family-stream-v1\0').update(body).digest();
const missing = () => new PlatformAuthError('not_found', 404, 'Album or media not found.');

/** @param {string|Buffer} secret @param {{userId:string,albumId:string,trackId:string,codec:string}} input @param {number} [nowMs] */
export function issueFamilyStreamTicket(secret, input, nowMs = Date.now()) {
  if (![input.userId, input.albumId, input.trackId].every(id => UUID.test(id)) || !['aac', 'opus'].includes(input.codec)) throw missing();
  const body = Buffer.from(JSON.stringify({ v: 1, u: input.userId, a: input.albumId, t: input.trackId, c: input.codec, exp: Math.floor(nowMs / 1000) + TTL_SECONDS })).toString('base64url');
  return `${body}.${signature(secret, body).toString('base64url')}`;
}

/** @param {string|Buffer} secret @param {unknown} ticket @param {string} albumId @param {string} trackId @param {number} [nowMs] */
export function verifyFamilyStreamTicket(secret, ticket, albumId, trackId, nowMs = Date.now()) {
  if (typeof ticket !== 'string' || ticket.length > 1024 || !/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(ticket)) throw missing();
  const [body, mac] = ticket.split('.');
  const actual = Buffer.from(mac, 'base64url');
  const expected = signature(secret, body);
  if (actual.length !== expected.length || !timingSafeEqual(actual, expected)) throw missing();
  let payload;
  try { payload = JSON.parse(Buffer.from(body, 'base64url').toString('utf8')); } catch { throw missing(); }
  const now = Math.floor(nowMs / 1000);
  if (payload?.v !== 1 || typeof payload.u !== 'string' || !UUID.test(payload.u) || typeof payload.a !== 'string' || typeof payload.t !== 'string' || payload.a.toLowerCase() !== albumId.toLowerCase() || payload.t.toLowerCase() !== trackId.toLowerCase() || !['aac', 'opus'].includes(payload.c) || !Number.isSafeInteger(payload.exp) || payload.exp <= now || payload.exp > now + TTL_SECONDS) throw missing();
  return { id: payload.u, codec: payload.c };
}
