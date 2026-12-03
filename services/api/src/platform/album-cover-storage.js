// @ts-check
// Experimental private alpha cover handling. The decoder process is bounded,
// but is not an OS sandbox and is not approved for arbitrary public uploads.
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { PlatformAuthError } from './auth-crypto.js';
import { inspectAlbumCover } from './album-cover.js';
import { reserveLogicalBudget } from './upload-budget.js';
import { SHARED_ALBUM_QUERY } from './album-account-access.js';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const MAX_OUTPUT = 2 * 1024 * 1024;
const MAX_CONCURRENT_COVER_DECODERS = 2;
let activeCoverDecoders = 0;
const missing = () => new PlatformAuthError('not_found', 404, 'Album or cover not found.');
const invalid = () => new PlatformAuthError('invalid_cover', 400, 'Cover image is invalid or unsupported.');
/** @param {{id: string}|null} actor @param {unknown} id */
function validate(actor, id) {
  if (!actor || typeof actor.id !== 'string' || !UUID.test(actor.id)) throw new PlatformAuthError('invalid_access_token', 401, 'Authentication required.');
  if (typeof id !== 'string' || !UUID.test(id)) throw missing();
}

/** @param {Uint8Array} bytes @param {unknown} contentType */
export async function normalizeAlbumCover(bytes, contentType) {
  inspectAlbumCover(bytes, contentType);
  if (activeCoverDecoders >= MAX_CONCURRENT_COVER_DECODERS) throw new PlatformAuthError('cover_decoder_busy', 503, 'Cover decoder is busy. Try again.');
  activeCoverDecoders++;
  try { return await new Promise((resolve, reject) => {
    const child = spawn(process.execPath, ['--max-old-space-size=128', fileURLToPath(new URL('./cover-decode-child.mjs', import.meta.url))], {
      shell: false, windowsHide: true, stdio: ['pipe', 'pipe', 'ignore'], env: { PATH: process.env.PATH || '' },
    });
    let done = false;
    let size = 0;
    /** @type {Buffer[]} */
    const chunks = [];
    const finish = (error) => {
      if (done) return;
      done = true; clearTimeout(timer);
      if (error) { child.kill('SIGKILL'); reject(error); }
      else resolve(Buffer.concat(chunks, size));
    };
    const timer = setTimeout(() => finish(invalid()), 15_000);
    timer.unref?.();
    child.once('error', () => finish(invalid()));
    child.stdin.on('error', () => {});
    child.stdout.on('data', chunk => {
      size += chunk.length;
      if (size > MAX_OUTPUT) { finish(invalid()); return; }
      chunks.push(chunk);
    });
    child.once('close', code => finish(code === 0 && size > 0 ? null : invalid()));
    child.stdin.end(Buffer.from(bytes));
  }); } finally { activeCoverDecoders--; }
}

/**
 * Owner-only private cover; a transaction and database trigger account for
 * replacement/deletion in the same quota as audio. No original is stored.
 * @param {import('pg').Pool} pool @param {{id: string}|null} actor @param {unknown} albumId
 * @param {Uint8Array} input @param {unknown} contentType @param {{globalBudgetBytes?:number}} [options]
 */
export async function putPrivateAlbumCover(pool, actor, albumId, input, contentType, { globalBudgetBytes } = {}) {
  validate(actor, albumId);
  const owned = await pool.query('SELECT id FROM album_drafts WHERE id=$1 AND owner_id=$2', [albumId, actor.id]);
  if (!owned.rows.length) throw missing();
  const output = /** @type {Buffer} */ (await normalizeAlbumCover(input, contentType));
  const client = await pool.connect();
  let inTransaction = false;
  try {
    await client.query('BEGIN'); inTransaction = true;
    // Reserve before taking per-album/quota locks; all growth uses the same order.
    await reserveLogicalBudget(client, globalBudgetBytes, 0);
    const locked = await client.query('SELECT id FROM album_drafts WHERE id=$1 AND owner_id=$2 FOR UPDATE', [albumId, actor.id]);
    if (!locked.rows.length) throw missing();
    const old = await client.query('SELECT octet_length(content)::int AS size FROM album_draft_covers WHERE album_id=$1 AND owner_id=$2', [albumId, actor.id]);
    await reserveLogicalBudget(client, globalBudgetBytes, Math.max(0, output.length - (old.rows[0]?.size || 0)));
    const updated = await client.query('UPDATE album_draft_covers SET content=$3, updated_at=now() WHERE album_id=$1 AND owner_id=$2 RETURNING album_id', [albumId, actor.id, output]);
    if (!updated.rows.length) await client.query('INSERT INTO album_draft_covers (album_id, owner_id, content) VALUES ($1,$2,$3)', [albumId, actor.id, output]);
    await client.query('COMMIT'); inTransaction = false;
    return { contentType: 'image/jpeg', sizeBytes: output.length };
  } catch (error) {
    if (inTransaction) await client.query('ROLLBACK');
    if (error?.message?.includes('album_cover_quota_exceeded') || error?.code === '23503') throw new PlatformAuthError('storage_quota_exceeded', 413, 'Cover exceeds available storage quota or quota is missing.');
    throw error;
  } finally { client.release(); }
}

/** @param {import('pg').Pool} pool @param {{id: string}|null} actor @param {unknown} albumId */
export async function getPrivateAlbumCover(pool, actor, albumId) {
  validate(actor, albumId);
  const result = await pool.query('SELECT content FROM album_draft_covers WHERE album_id=$1 AND owner_id=$2', [albumId, actor.id]);
  if (!result.rows.length) throw missing();
  return result.rows[0].content;
}

/** @param {import('pg').Pool} pool @param {{id: string}|null} actor @param {unknown} albumId */
export async function getAccountSharedAlbumCover(pool, actor, albumId) {
  validate(actor, albumId);
  const result = await pool.query(`WITH shared AS (${SHARED_ALBUM_QUERY}) SELECT c.content FROM shared s
    JOIN album_draft_covers c ON c.album_id=s.id WHERE s.all_ready`, [albumId, actor.id]);
  if (!result.rows.length) throw missing();
  return result.rows[0].content;
}
