import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import sharp from 'sharp';
import { PGlite } from '@electric-sql/pglite';
import { vector } from '@electric-sql/pglite-pgvector';
import { runPlatformMigrations } from '../src/platform/migrations.js';
import { createPrivateAlbumDraft, deletePrivateAlbumDraft } from '../src/platform/albums.js';
import { grantAlbumAccountAccess } from '../src/platform/album-account-access.js';
import { normalizeAlbumCover, putPrivateAlbumCover, getPrivateAlbumCover, getAccountSharedAlbumCover } from '../src/platform/album-cover-storage.js';

test('cover decoder rejects malformed, incorrect type and unreasonable dimensions, strips metadata and limits size', async () => {
  const png = await sharp({ create: { width: 32, height: 32, channels: 3, background: '#aabbcc' } }).png().withMetadata({ exif: { IFD0: { Copyright: 'synthetic secret' } } }).toBuffer();
  const output = await normalizeAlbumCover(png, 'image/png');
  const metadata = await sharp(output).metadata();
  assert.equal(metadata.format, 'jpeg'); assert.equal(metadata.exif, undefined);
  await assert.rejects(normalizeAlbumCover(png, 'image/jpeg'), e => e.code === 'invalid_cover');
  await assert.rejects(normalizeAlbumCover(Buffer.concat([png.subarray(0, 8), Buffer.alloc(10)]), 'image/png'), e => e.code === 'invalid_cover');
  const wide = await sharp({ create: { width: 8193, height: 1, channels: 3, background: '#ffffff' } }).png().toBuffer();
  await assert.rejects(normalizeAlbumCover(wide, 'image/png'), e => e.code === 'invalid_cover');
  await assert.rejects(normalizeAlbumCover(Buffer.alloc(8 * 1024 * 1024 + 1), 'image/png'), e => e.code === 'invalid_cover');
});


test('cover decoding has a bounded concurrency limit and recovers after completion', async () => {
  const png = await sharp({ create: { width: 32, height: 32, channels: 3, background: '#123456' } }).png().toBuffer();
  const outcomes = await Promise.allSettled([normalizeAlbumCover(png, 'image/png'), normalizeAlbumCover(png, 'image/png'), normalizeAlbumCover(png, 'image/png')]);
  assert.equal(outcomes.filter(r => r.status === 'fulfilled').length, 2);
  assert.equal(outcomes.filter(r => r.status === 'rejected' && r.reason.code === 'cover_decoder_busy').length, 1);
  assert.ok((await normalizeAlbumCover(png, 'image/png')).length > 0);
});

test('cover storage is owner-only, enforces quota, checks named-account album eligibility, and accounts deletion', async () => {
  const db = new PGlite({ extensions: { vector } }); await db.waitReady;
  const query = async (sql, values) => values?.length ? db.query(sql, values) : (await db.exec(sql)).at(-1) ?? { rows: [] };
  const pool = { query, connect: async () => ({ query, release() {} }) };
  try {
    await runPlatformMigrations(pool);
    const [owner, listener, other] = (await pool.query("INSERT INTO users (display_name) VALUES ('Owner'), ('Listener'), ('Other') RETURNING id")).rows;
    await pool.query('INSERT INTO user_quotas (user_id, storage_limit_bytes, monthly_upload_limit) VALUES ($1, 5, 10)', [owner.id]);
    const id = (await pool.query("INSERT INTO tracks (owner_id,title,artist_display,fingerprint) VALUES ($1, 'A', 'B', '{\"ingestComplete\":true}') RETURNING id", [owner.id])).rows[0].id;
    const draft = await createPrivateAlbumDraft(pool, owner, { title: 'Album', artistDisplay: 'Artist', trackIds: [id] });
    const image = await sharp({ create: { width: 16, height: 16, channels: 3, background: '#123456' } }).png().toBuffer();
    await assert.rejects(putPrivateAlbumCover(pool, other, draft.id, image, 'image/png'), e => e.code === 'not_found');
    await assert.rejects(putPrivateAlbumCover(pool, owner, draft.id, image, 'image/png'), e => e.code === 'storage_quota_exceeded');
    assert.equal((await pool.query('SELECT storage_used_bytes FROM user_quotas WHERE user_id=$1', [owner.id])).rows[0].storage_used_bytes, 0);
    await pool.query('UPDATE user_quotas SET storage_limit_bytes=1000000 WHERE user_id=$1', [owner.id]);
    await assert.rejects(putPrivateAlbumCover(pool, owner, draft.id, image, 'image/png', { globalBudgetBytes: 1 }), e => e.code === 'global_storage_limit');
    const result = await putPrivateAlbumCover(pool, owner, draft.id, image, 'image/png', { globalBudgetBytes: 1000000 });
    const first = await getPrivateAlbumCover(pool, owner, draft.id);
    assert.equal(first.length, result.sizeBytes);
    assert.equal(Number((await pool.query('SELECT storage_used_bytes FROM user_quotas WHERE user_id=$1', [owner.id])).rows[0].storage_used_bytes), first.length);
    await putPrivateAlbumCover(pool, owner, draft.id, image, 'image/png', { globalBudgetBytes: first.length });
    assert.equal(Number((await pool.query('SELECT storage_used_bytes FROM user_quotas WHERE user_id=$1', [owner.id])).rows[0].storage_used_bytes), first.length, 'replacement must not double charge');
    await assert.rejects(getPrivateAlbumCover(pool, other, draft.id), e => e.code === 'not_found');
    await grantAlbumAccountAccess(pool, owner, draft.id, { recipientId: listener.id, rightsConfirmed: true, durationDays: 7 });
    await assert.rejects(getAccountSharedAlbumCover(pool, listener, draft.id), e => e.code === 'not_found');
    const mediaId = (await pool.query("INSERT INTO media_objects (track_id,object_kind,bucket_name,object_key,sha256,size_bytes,content_type) VALUES ($1,'aac','bucket',$2,$3,1,'audio/mp4') RETURNING id", [id, randomUUID(), 'a'.repeat(64)])).rows[0].id;
    await pool.query("INSERT INTO track_variants (track_id,media_object_id,codec) VALUES ($1,$2,'aac')", [id, mediaId]);
    assert.deepEqual(await getAccountSharedAlbumCover(pool, listener, draft.id), first);
    await assert.rejects(getAccountSharedAlbumCover(pool, other, draft.id), e => e.code === 'not_found');
    await pool.query("UPDATE album_draft_account_grants SET revoked_at=now() WHERE album_id=$1", [draft.id]);
    await assert.rejects(getAccountSharedAlbumCover(pool, listener, draft.id), e => e.code === 'not_found');
    await deletePrivateAlbumDraft(pool, owner, draft.id);
    assert.equal(Number((await pool.query('SELECT storage_used_bytes FROM user_quotas WHERE user_id=$1', [owner.id])).rows[0].storage_used_bytes), 0, 'cascade deletion returns cover quota');
  } finally { await db.close(); }
});
