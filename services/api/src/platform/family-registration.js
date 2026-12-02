// @ts-check
// Administrative building block only. No remote issuance endpoint is exposed.
import { createHash, randomBytes } from 'node:crypto';
import { PlatformAuthError } from './auth-crypto.js';
const INVALID = () => new PlatformAuthError('invalid_invitation', 403, 'Registration invitation is invalid, expired or used.');
/** @param {unknown} code */
export function hashFamilyInvitation(code) {
  if (typeof code !== 'string' || !/^[A-Za-z0-9_-]{43}$/.test(code)) throw INVALID();
  return createHash('sha256').update('vision-family-invitation-v1\0').update(code).digest('hex');
}
/**
 * Create one invitation; return the plaintext exactly once to the trusted caller.
 * The caller must transmit it privately and must never log it.
 * @param {import('pg').Pool} pool
 * @param {{storageLimitBytes:number,monthlyUploadLimit:number,expiresInHours:number,nowMs?:number}} options
 */
export async function createFamilyRegistrationInvitation(pool, { storageLimitBytes, monthlyUploadLimit, expiresInHours, nowMs = Date.now() }) {
  if (!Number.isSafeInteger(storageLimitBytes) || storageLimitBytes < 0 || storageLimitBytes > 1099511627776 || !Number.isInteger(monthlyUploadLimit) || monthlyUploadLimit < 0 || monthlyUploadLimit > 10000 || !Number.isInteger(expiresInHours) || expiresInHours < 1 || expiresInHours > 168) throw new Error('Invalid invitation quota or duration.');
  const code = randomBytes(32).toString('base64url');
  const created = new Date(nowMs), expires = new Date(nowMs + expiresInHours * 3600000);
  await pool.query('INSERT INTO family_registration_invitations (code_hash, created_at, expires_at, storage_limit_bytes, monthly_upload_limit) VALUES ($1,$2,$3,$4,$5)', [hashFamilyInvitation(code), created, expires, storageLimitBytes, monthlyUploadLimit]);
  return { code, expiresAt: expires.toISOString() };
}
/** @param {import('pg').PoolClient} client @param {unknown} code @param {number} nowMs */
export async function lockFamilyRegistrationInvitation(client, code, nowMs) {
  const hash = hashFamilyInvitation(code);
  const result = await client.query('SELECT storage_limit_bytes, monthly_upload_limit FROM family_registration_invitations WHERE code_hash=$1 AND consumed_at IS NULL AND revoked_at IS NULL AND expires_at > $2 FOR UPDATE', [hash, new Date(nowMs)]);
  if (!result.rows.length) throw INVALID();
  return { hash, ...result.rows[0] };
}
