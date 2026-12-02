// @ts-check
// Experimental named-account album grants; deployment remains disabled.
import { PlatformAuthError, normalizeEmail } from './auth-crypto.js';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const notFound = () => new PlatformAuthError('not_found', 404, 'Album or account not found.');
const invalid = message => new PlatformAuthError('invalid_input', 400, message);

/** @param {{id: string}|null} actor */
function requireActor(actor) {
  if (!actor || typeof actor.id !== 'string' || !UUID.test(actor.id)) throw new PlatformAuthError('invalid_access_token', 401, 'Authentication required.');
}
/** @param {unknown} id */
function validId(id) { return typeof id === 'string' && UUID.test(id); }

/**
 * Grant a specific existing active account temporary access; this does not
 * publish a track or create a public link.
 * @param {import('pg').Pool} pool
 * @param {{id: string}|null} actor
 * @param {unknown} albumId
 * @param {{recipientId?: unknown, recipientEmail?: unknown, rightsConfirmed: unknown, durationDays: unknown}} input
 */
export async function grantAlbumAccountAccess(pool, actor, albumId, input) {
  requireActor(actor);
  if (!validId(albumId) || (!!input?.recipientId === !!input?.recipientEmail)) throw invalid('Provide one recipient and a valid album.');
  const recipientId = input.recipientId ?? null;
  if (recipientId !== null && !validId(recipientId)) throw invalid('Invalid account identifier.');
  const email = input.recipientEmail != null ? normalizeEmail(input.recipientEmail) : null;
  if (input.rightsConfirmed !== true) throw invalid('Confirm the right to share all album content.');
  if (!Number.isInteger(input.durationDays) || Number(input.durationDays) < 1 || Number(input.durationDays) > 30) throw invalid('Duration must be 1 to 30 days.');
  if (String(recipientId).toLowerCase() === actor.id.toLowerCase()) throw invalid('The recipient must be another account.');
  const result = await pool.query(`
    INSERT INTO album_draft_account_grants (album_id, owner_id, recipient_id, rights_confirmed_at, expires_at)
    SELECT d.id, d.owner_id, u.id, now(), now() + ($4::integer * interval '1 day')
    FROM album_drafts d JOIN users u ON (u.id = $3::uuid OR lower(u.email) = $5::text) AND u.status = 'active' AND u.id <> $2::uuid
    JOIN users owner ON owner.id = d.owner_id AND owner.status = 'active'
    WHERE d.id = $1 AND d.owner_id = $2
    ON CONFLICT (album_id, recipient_id) DO UPDATE SET
      rights_confirmed_at = EXCLUDED.rights_confirmed_at, expires_at = EXCLUDED.expires_at, revoked_at = NULL
    RETURNING album_id, recipient_id, rights_confirmed_at, expires_at
  `, [albumId, actor.id, recipientId, input.durationDays, email]);
  if (!result.rows.length) throw notFound();
  const row = result.rows[0];
  return { albumId: row.album_id, recipientId: row.recipient_id, rightsConfirmedAt: row.rights_confirmed_at, expiresAt: row.expires_at };
}

/** @param {import('pg').Pool} pool @param {{id: string}|null} actor @param {unknown} albumId @param {unknown} recipientId */
export async function revokeAlbumAccountAccess(pool, actor, albumId, recipientId) {
  requireActor(actor);
  if (!validId(albumId) || !validId(recipientId)) throw invalid('Invalid account or album identifier.');
  const result = await pool.query(`UPDATE album_draft_account_grants SET revoked_at = COALESCE(revoked_at, now())
    WHERE album_id = $1 AND owner_id = $2 AND recipient_id = $3 RETURNING album_id`, [albumId, actor.id, recipientId]);
  if (!result.rows.length) throw notFound();
}

/** Owner-only revocation by an account's email, with no email in URL or logs.
 * @param {import('pg').Pool} pool @param {{id: string}|null} actor @param {unknown} albumId @param {unknown} recipientEmail */
export async function revokeAlbumAccessByEmail(pool, actor, albumId, recipientEmail) {
  requireActor(actor);
  if (!validId(albumId)) throw invalid('Invalid album identifier.');
  const email = normalizeEmail(recipientEmail);
  const result = await pool.query(`UPDATE album_draft_account_grants g SET revoked_at = COALESCE(g.revoked_at, now())
    FROM users u WHERE g.album_id = $1 AND g.owner_id = $2 AND g.recipient_id = u.id AND lower(u.email) = $3 RETURNING g.album_id`, [albumId, actor.id, email]);
  if (!result.rows.length) throw notFound();
}

/**
 * Shared metadata checks the account, expiry, claims and processing on every call.
 * @param {import('pg').Pool} pool @param {{id: string}|null} actor @param {unknown} albumId
 */
export async function getAccountSharedAlbum(pool, actor, albumId) {
  requireActor(actor);
  if (!validId(albumId)) throw notFound();
  const result = await pool.query(SHARED_ALBUM_QUERY, [albumId, actor.id]);
  const row = result.rows[0];
  if (!row || !row.all_ready) throw notFound();
  return { id: row.id, title: row.title, artistDisplay: row.artist_display, tracks: row.tracks };
}

// Keep the checks identical for metadata and media issuance.
export const SHARED_ALBUM_QUERY = `
    SELECT d.id, d.title, d.artist_display,
      json_agg(json_build_object('id', t.id, 'position', dt.position, 'title', t.title) ORDER BY dt.position) AS tracks,
      bool_and(t.status = 'quarantine' AND t.visibility = 'private'
        AND COALESCE(t.fingerprint->>'ingestComplete' = 'true', false)
        AND NOT EXISTS (SELECT 1 FROM rights_claims c WHERE c.track_id = t.id AND c.status IN ('open', 'counter_notice', 'accepted'))
        AND EXISTS (SELECT 1 FROM track_variants tv JOIN media_objects m ON m.id = tv.media_object_id AND m.track_id = t.id
          WHERE tv.track_id = t.id AND tv.codec IN ('aac', 'opus') AND m.lifecycle_state = 'quarantine')
      ) AS all_ready
    FROM album_drafts d
    JOIN album_draft_account_grants g ON g.album_id = d.id AND g.owner_id = d.owner_id
    JOIN users recipient ON recipient.id = g.recipient_id AND recipient.status = 'active'
    JOIN users owner ON owner.id = d.owner_id AND owner.status = 'active'
    JOIN album_draft_tracks dt ON dt.album_id = d.id AND dt.owner_id = d.owner_id
    JOIN tracks t ON t.id = dt.track_id AND t.owner_id = dt.owner_id
    WHERE d.id = $1 AND g.recipient_id = $2 AND g.revoked_at IS NULL AND g.expires_at > now()
    GROUP BY d.id
  `;

/**
 * List only albums the active listener can open now, using exactly the same
 * readiness/rights checks as direct access. Cursor order is stable UUID order.
 * @param {import('pg').Pool} pool @param {{id:string}|null} actor @param {URLSearchParams} params
 */
export async function listAccountSharedAlbums(pool, actor, params) {
  requireActor(actor);
  for (const key of params.keys()) if (!['limit', 'after'].includes(key) || params.getAll(key).length !== 1) throw invalid('Invalid list parameters.');
  const rawLimit = params.get('limit');
  if (rawLimit !== null && !/^(?:[1-9]|[1-9][0-9]|100)$/.test(rawLimit)) throw invalid('Limit must be between 1 and 100.');
  const limit = rawLimit === null ? 50 : Number(rawLimit);
  const after = params.get('after');
  if (after !== null && !validId(after)) throw invalid('Invalid album cursor.');
  const shared = SHARED_ALBUM_QUERY.replace('WHERE d.id = $1 AND g.recipient_id = $2', 'WHERE d.id = granted.album_id AND g.recipient_id = $1');
  const result = await pool.query(`SELECT s.id, s.title, s.artist_display FROM album_draft_account_grants granted
    CROSS JOIN LATERAL (${shared}) s
    WHERE granted.recipient_id = $1 AND granted.revoked_at IS NULL AND granted.expires_at > now()
      AND ($2::uuid IS NULL OR granted.album_id > $2::uuid) AND s.all_ready
    ORDER BY granted.album_id LIMIT $3`, [actor.id, after, limit + 1]);
  const rows = result.rows.slice(0, limit);
  return { items: rows.map(row => ({ id: row.id, title: row.title, artistDisplay: row.artist_display })), nextCursor: result.rows.length > limit ? rows[rows.length - 1].id : null };
}

/**
 * Issue a short-lived URL only for an eligible processed variant in this album.
 * Revoking a grant stops new issuance but cannot invalidate an already-issued
 * S3 URL or bytes already received. Never log or store the returned URL.
 * @param {import('pg').Pool} pool @param {{id: string}|null} actor
 * @param {unknown} albumId @param {unknown} trackId
 * @param {{storage?: import('./storage.js').PlatformStorage, codec?: string}} [options]
 */
export async function createAccountSharedAlbumMediaUrl(pool, actor, albumId, trackId, { storage, codec = 'auto' } = {}) {
  requireActor(actor);
  if (!validId(albumId) || !validId(trackId)) throw notFound();
  if (!['auto', 'aac', 'opus'].includes(codec)) throw invalid('codec must be auto, aac or opus.');
  if (!storage) throw new PlatformAuthError('storage_unavailable', 503, 'Private media storage is not configured.');
  const media = await getAccountSharedAlbumMediaObject(pool, actor, albumId, trackId, codec);
  const expiresInSeconds = 60;
  const url = await storage.createDownloadUrl({ key: media.object_key, contentType: media.content_type, expiresInSeconds });
  return { trackId, codec: media.codec, contentType: media.content_type, url, expiresInSeconds, cacheControl: 'private, no-store' };
}

/** @param {import('pg').Pool} pool @param {{id: string}|null} actor @param {unknown} albumId @param {unknown} trackId @param {string} [codec] */
export async function getAccountSharedAlbumMediaObject(pool, actor, albumId, trackId, codec = 'auto') {
  requireActor(actor);
  if (!validId(albumId) || !validId(trackId)) throw notFound();
  if (!['auto', 'aac', 'opus'].includes(codec)) throw invalid('codec must be auto, aac or opus.');
  const result = await pool.query(`WITH shared AS (${SHARED_ALBUM_QUERY})
    SELECT m.object_key, m.content_type, tv.codec
    FROM shared s JOIN album_draft_tracks dt ON dt.album_id = s.id AND dt.track_id = $3
    JOIN track_variants tv ON tv.track_id = dt.track_id
    JOIN media_objects m ON m.id = tv.media_object_id AND m.track_id = dt.track_id
    WHERE s.all_ready AND m.lifecycle_state = 'quarantine' AND tv.codec IN ('aac', 'opus')
      AND ($4 = 'auto' OR tv.codec = $4)
    ORDER BY CASE tv.codec WHEN 'aac' THEN 0 ELSE 1 END, m.created_at DESC, m.id DESC LIMIT 1`, [albumId, actor.id, trackId, codec]);
  if (!result.rows.length) throw notFound();
  return result.rows[0];
}
