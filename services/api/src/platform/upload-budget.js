// @ts-check
import { PlatformAuthError } from './auth-crypto.js';

// This is a logical admission budget for accounted originals and covers, NOT a
// filesystem quota. Temporary copies, transcoded variants and DB/WAL are extra.
export const DEFAULT_UPLOAD_BUDGET = 10 * 1024 * 1024 * 1024;

/** Serialize budget-consuming changes across API processes inside the caller's transaction.
 * @param {import('pg').PoolClient} client @param {number | undefined} limitBytes @param {number} delta */
export async function reserveLogicalBudget(client, limitBytes, delta) {
  if (limitBytes === undefined) return;
  if (!Number.isSafeInteger(limitBytes) || limitBytes < 1 || !Number.isSafeInteger(delta)) throw new Error('Invalid upload budget.');
  await client.query('SELECT pg_advisory_xact_lock(1447646030, 1)');
  if (delta <= 0) return;
  const result = await client.query('SELECT COALESCE(SUM(storage_used_bytes + storage_reserved_bytes), 0)::text AS committed FROM user_quotas');
  if (BigInt(result.rows[0].committed) + BigInt(delta) > BigInt(limitBytes)) {
    throw new PlatformAuthError('global_storage_limit', 507, 'The server upload budget is full.');
  }
}
