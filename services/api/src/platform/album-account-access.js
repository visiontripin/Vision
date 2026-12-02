// @ts-check
// Experimental internal account grants: no HTTP endpoints or media URLs.
import { PlatformAuthError } from './auth-crypto.js';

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
 * publish a track, create a link, or allow a recipient to access media yet.
 * @param {import('pg').Pool} pool
 * @param {{id: string}|null} actor
 * @param {unknown} albumId
 * @param {{recipientId: unknown, rightsConfirmed: unknown, durationDays: unknown}} input
 */
export async function grantAlbumAccountAccess(pool, actor, albumId, input) {
  requireActor(actor);
  if (!validId(albumId) || !validId(input?.recipientId)) throw invalid('Invalid account or album identifier.');
  if (input.rightsConfirmed !== true) throw invalid('Confirm the right to share all album content.');
  if (!Number.isInteger(input.durationDays) || Number(input.durationDays) < 1 || Number(input.durationDays) > 30) throw invalid('Duration must be 1 to 30 days.');
  if (String(input.recipientId).toLowerCase() === actor.id.toLowerCase()) throw invalid('The recipient must be another account.');
  const result = await pool.query(`
    INSERT INTO album_draft_account_grants (album_id, owner_id, recipient_id, rights_confirmed_at, expires_at)
    SELECT d.id, d.owner_id, u.id, now(), now() + ($4::integer * interval '1 day')
    FROM album_drafts d JOIN users u ON u.id = $3 AND u.status = 'active'
    JOIN users owner ON owner.id = d.owner_id AND owner.status = 'active'
    WHERE d.id = $1 AND d.owner_id = $2
    ON CONFLICT (album_id, recipient_id) DO UPDATE SET
      rights_confirmed_at = EXCLUDED.rights_confirmed_at, expires_at = EXCLUDED.expires_at, revoked_at = NULL
    RETURNING album_id, recipient_id, rights_confirmed_at, expires_at
  `, [albumId, actor.id, input.recipientId, input.durationDays]);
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

/**
 * Internal preview only; checks the named account, expiry, claims and complete
 * processing on every call. No media URL is returned. A future media endpoint
 * must repeat these checks at issuance and address short-lived URL revocation.
 * @param {import('pg').Pool} pool @param {{id: string}|null} actor @param {unknown} albumId
 */
export async function getAccountSharedAlbum(pool, actor, albumId) {
  requireActor(actor);
  if (!validId(albumId)) throw notFound();
  const result = await pool.query(`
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
  `, [albumId, actor.id]);
  const row = result.rows[0];
  if (!row || !row.all_ready) throw notFound();
  return { id: row.id, title: row.title, artistDisplay: row.artist_display, tracks: row.tracks };
}
