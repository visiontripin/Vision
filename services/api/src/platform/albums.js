// @ts-check
// Internal validation for a future private album draft. This module does not
// persist albums, create upload URLs, or authorize publication.
import { PlatformAuthError } from './auth-crypto.js';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
export const MAX_ALBUM_TRACKS = 100;

function invalid(message) { return new PlatformAuthError('invalid_input', 400, message); }

/**
 * Validate already-server-loaded track records, never raw owner IDs from a client.
 * The owner must manage every selected track; admin bypass is intentionally absent.
 * A published/in-review track must not be silently repackaged as a draft.
 * @param {{id: string}|null} actor
 * @param {{title: unknown, artistDisplay: unknown, tracks: unknown}} input
 * @returns {{title: string, artistDisplay: string, tracks: {id: string, position: number}[], visibility: 'private'}}
 */
export function validateAlbumDraft(actor, input) {
  if (!actor || typeof actor.id !== 'string' || !UUID.test(actor.id)) throw new PlatformAuthError('invalid_access_token', 401, 'Authentication required.');
  if (!input || typeof input.title !== 'string' || input.title.trim().length < 1 || input.title.trim().length > 300) throw invalid('Album title must be between 1 and 300 characters.');
  if (typeof input.artistDisplay !== 'string' || input.artistDisplay.trim().length < 1 || input.artistDisplay.trim().length > 300) throw invalid('Artist name must be between 1 and 300 characters.');
  if (!Array.isArray(input.tracks) || input.tracks.length < 1 || input.tracks.length > MAX_ALBUM_TRACKS) throw invalid(`An album must contain between 1 and ${MAX_ALBUM_TRACKS} tracks.`);
  const seen = new Set();
  const tracks = input.tracks.map((track, index) => {
    if (!track || typeof track !== 'object' || typeof track.id !== 'string' || !UUID.test(track.id)) throw invalid('Invalid track identifier.');
    if (typeof track.ownerId !== 'string' || track.ownerId.toLowerCase() !== actor.id.toLowerCase()) throw new PlatformAuthError('not_found', 404, 'Track not found.');
    const id = track.id.toLowerCase();
    if (seen.has(id)) throw invalid('An album cannot contain the same track more than once.');
    if (track.status !== 'quarantine' || track.visibility !== 'private') throw invalid('Only private quarantined tracks can be added to a draft.');
    seen.add(id);
    return { id, position: index + 1 };
  });
  return { title: input.title.trim(), artistDisplay: input.artistDisplay.trim(), tracks, visibility: 'private' };
}

/**
 * Create a draft transactionally from server-loaded and locked tracks.
 * Internal API only: callers must authenticate and must not expose it as a
 * public endpoint before a contract and authorization review.
 * @param {import('pg').Pool} pool
 * @param {{id: string}|null} actor
 * @param {{title: unknown, artistDisplay: unknown, trackIds: unknown}} input
 */
export async function createPrivateAlbumDraft(pool, actor, input) {
  if (!actor || typeof actor.id !== 'string' || !UUID.test(actor.id)) throw new PlatformAuthError('invalid_access_token', 401, 'Authentication required.');
  if (!input || !Array.isArray(input.trackIds) || input.trackIds.length < 1 || input.trackIds.length > MAX_ALBUM_TRACKS || !input.trackIds.every(id => typeof id === 'string' && UUID.test(id))) throw invalid('Invalid album track identifiers.');
  const ids = input.trackIds.map(id => id.toLowerCase());
  if (new Set(ids).size !== ids.length) throw invalid('An album cannot contain the same track more than once.');
  const client = await pool.connect();
  let started = false;
  try {
    await client.query('BEGIN');
    started = true;
    const rows = await client.query('SELECT id, owner_id, status, visibility FROM tracks WHERE id = ANY($1::uuid[]) ORDER BY id FOR UPDATE', [ids]);
    const byId = new Map(rows.rows.map(row => [row.id, row]));
    if (byId.size !== ids.length) throw new PlatformAuthError('not_found', 404, 'Track not found.');
    const draft = validateAlbumDraft(actor, {
      title: input.title,
      artistDisplay: input.artistDisplay,
      tracks: ids.map(id => { const row = byId.get(id); return { id: row.id, ownerId: row.owner_id, status: row.status, visibility: row.visibility }; }),
    });
    const created = await client.query('INSERT INTO album_drafts (owner_id, title, artist_display) VALUES ($1,$2,$3) RETURNING id, created_at', [actor.id, draft.title, draft.artistDisplay]);
    for (const track of draft.tracks) {
      await client.query('INSERT INTO album_draft_tracks (album_id, track_id, owner_id, position) VALUES ($1,$2,$3,$4)', [created.rows[0].id, track.id, actor.id, track.position]);
    }
    await client.query('COMMIT');
    started = false;
    return { id: created.rows[0].id, createdAt: created.rows[0].created_at, ...draft };
  } catch (error) {
    if (started) await client.query('ROLLBACK');
    if (error?.code === '23505') throw new PlatformAuthError('album_track_conflict', 409, 'A track already belongs to an album draft.');
    throw error;
  } finally {
    client.release();
  }
}

/** Owner-scoped internal read; track state is current, not a publication guarantee.
 * @param {import('pg').Pool} pool
 * @param {{id: string}|null} actor
 * @param {unknown} albumId
 */
export async function getPrivateAlbumDraft(pool, actor, albumId) {
  validateDraftAccess(actor, albumId);
  const result = await pool.query(`SELECT d.id, d.title, d.artist_display, d.created_at, d.updated_at,
    COALESCE(json_agg(json_build_object('id', t.id, 'position', dt.position,
      'status', t.status, 'visibility', t.visibility) ORDER BY dt.position)
      FILTER (WHERE t.id IS NOT NULL), '[]'::json) AS tracks
    FROM album_drafts d
    LEFT JOIN album_draft_tracks dt ON dt.album_id = d.id AND dt.owner_id = d.owner_id
    LEFT JOIN tracks t ON t.id = dt.track_id AND t.owner_id = dt.owner_id
    WHERE d.id = $1 AND d.owner_id = $2
    GROUP BY d.id`, [albumId, actor.id]);
  if (!result.rows.length) throw new PlatformAuthError('not_found', 404, 'Album draft not found.');
  const row = result.rows[0];
  return { id: row.id, title: row.title, artistDisplay: row.artist_display, createdAt: row.created_at, updatedAt: row.updated_at, visibility: 'private', tracks: row.tracks };
}

/** Delete only the draft and its associations, never its underlying tracks or media.
 * @param {import('pg').Pool} pool
 * @param {{id: string}|null} actor
 * @param {unknown} albumId
 */
export async function deletePrivateAlbumDraft(pool, actor, albumId) {
  validateDraftAccess(actor, albumId);
  const result = await pool.query('DELETE FROM album_drafts WHERE id = $1 AND owner_id = $2 RETURNING id', [albumId, actor.id]);
  if (!result.rows.length) throw new PlatformAuthError('not_found', 404, 'Album draft not found.');
}

/** @param {{id: string}|null} actor @param {unknown} albumId */
function validateDraftAccess(actor, albumId) {
  if (!actor || typeof actor.id !== 'string' || !UUID.test(actor.id)) throw new PlatformAuthError('invalid_access_token', 401, 'Authentication required.');
  if (typeof albumId !== 'string' || !UUID.test(albumId)) throw invalid('Invalid album identifier.');
}
