// Runs only inside the disposable isolated rehearsal API container.
import { randomUUID, createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { Pool } from 'pg';
import { S3Client, PutObjectCommand } from '@aws-sdk/client-s3';

if (process.env.VISION_REHEARSAL_FIXTURE !== 'isolated-only') throw new Error('Refusing to run outside the isolated rehearsal.');
const trackId = '72345678-1234-4234-8234-123456789012';
const quarantinedId = 'a2345678-1234-4234-8234-123456789012';
const ownerId = '82345678-1234-4234-8234-123456789012';
const objectId = '92345678-1234-4234-8234-123456789012';
const key = `media/${ownerId}/${trackId}/${objectId}`;
const pool = new Pool({ connectionString: process.env.PLATFORM_DATABASE_URL });
const runFfmpeg = args => {
  const result = spawnSync('ffmpeg', args, { maxBuffer: 4 * 1024 * 1024 });
  if (result.error || result.status !== 0) throw new Error(`ffmpeg failed: ${result.error?.message || result.stderr.toString().slice(-800)}`);
  return result.stdout;
};
try {
  if (process.argv[1] === 'seed') {
    const audio = runFfmpeg(['-v', 'error', '-f', 'lavfi', '-i', 'sine=frequency=440:duration=1', '-f', 'mp3', 'pipe:1']);
    const sha = createHash('sha256').update(audio).digest('hex');
    const storage = new S3Client({ endpoint: process.env.PLATFORM_S3_ENDPOINT, region: process.env.PLATFORM_S3_REGION, forcePathStyle: true, credentials: { accessKeyId: process.env.PLATFORM_S3_ACCESS_KEY_ID, secretAccessKey: process.env.PLATFORM_S3_SECRET_ACCESS_KEY } });
    try { await storage.send(new PutObjectCommand({ Bucket: process.env.PLATFORM_S3_BUCKET, Key: key, Body: audio, ContentType: 'audio/mpeg' })); } finally { storage.destroy(); }
    await pool.query('BEGIN');
    await pool.query('INSERT INTO users (id, display_name, primary_role) VALUES ($1, $2, $3)', [ownerId, 'Synthetic rehearsal artist', 'artist']);
    await pool.query("INSERT INTO tracks (id, owner_id, title, artist_display, status, visibility, rights_confirmed_at, rights_offer_version, duration_ms, size_bytes, sha256) VALUES ($1,$2,$3,$4,'quarantine','private',now(),'synthetic-test',1000,$5,$6)", [trackId, ownerId, 'Synthetic rehearsal tone', 'Synthetic rehearsal artist', audio.length, sha]);
    await pool.query("INSERT INTO tracks (id, owner_id, title, artist_display, status, visibility) VALUES ($1,$2,'Quarantined rehearsal tone','Synthetic rehearsal artist','quarantine','private')", [quarantinedId, ownerId]);
    await pool.query("INSERT INTO moderation_queue (id, track_id, reason, status, decision, decided_at) VALUES ($1,$2,'synthetic test','approved','synthetic test',now())", [randomUUID(), trackId]);
    await pool.query("UPDATE tracks SET status='published', visibility='public', published_at=now() WHERE id=$1", [trackId]);
    await pool.query("INSERT INTO media_objects (id, track_id, object_kind, bucket_name, object_key, sha256, size_bytes, lifecycle_state, content_type) VALUES ($1,$2,'original',$3,$4,$5,$6,'ready','audio/mpeg')", [objectId, trackId, process.env.PLATFORM_S3_BUCKET, key, sha, audio.length]);
    await pool.query('COMMIT');
    console.log('Synthetic audio and matching approved catalog record created in isolated project.');
  } else if (process.argv[1] === 'verify') {
    const base = 'http://127.0.0.1:4400';
    const catalog = await fetch(`${base}/api/v2/catalog?q=Synthetic%20rehearsal%20tone`);
    if (!catalog.ok || !(await catalog.json()).items.some(item => item.id === trackId)) throw new Error('Restored fixture missing from catalog.');
    const privateCatalog = await fetch(`${base}/api/v2/catalog?q=Quarantined%20rehearsal%20tone`);
    if (!privateCatalog.ok || (await privateCatalog.json()).items.some(item => item.id === quarantinedId)) throw new Error('Quarantined track appeared in public catalog.');
    const privateMedia = await fetch(`${base}/api/v2/tracks/${quarantinedId}/media?codec=original`);
    if (privateMedia.status !== 404) throw new Error(`Quarantined track was not hidden: ${privateMedia.status}`);
    const media = await fetch(`${base}/api/v2/tracks/${trackId}/media?codec=original`);
    if (!media.ok) throw new Error(`Restored fixture media API failed: ${media.status}`);
    const signed = await media.json();
    const response = await fetch(signed.url);
    if (!response.ok) throw new Error(`Signed media fetch failed: ${response.status}`);
    const bytes = Buffer.from(await response.arrayBuffer());
    const row = await pool.query('SELECT sha256, size_bytes FROM media_objects WHERE id=$1 AND track_id=$2', [objectId, trackId]);
    if (!row.rows[0] || Number(row.rows[0].size_bytes) !== bytes.length || row.rows[0].sha256.trim() !== createHash('sha256').update(bytes).digest('hex')) throw new Error('Restored audio metadata and bytes differ.');
    const range = await fetch(signed.url, { headers: { Range: 'bytes=0-31' } });
    const rangeBytes = Buffer.from(await range.arrayBuffer());
    if (range.status !== 206 || range.headers.get('content-range') !== `bytes 0-31/${bytes.length}` || !rangeBytes.equals(bytes.subarray(0, 32))) throw new Error('Signed media range request did not return the expected bytes.');
    const decoded = spawnSync('ffmpeg', ['-v', 'error', '-i', 'pipe:0', '-f', 'null', '-'], { input: bytes });
    if (decoded.error || decoded.status !== 0) throw new Error('Restored audio could not be decoded.');
    console.log('Restored synthetic track verified in catalog, signed media fetched, hash matched and audio decoded.');
    console.log('Quarantined track excluded from public catalog and media; signed range request verified.');
  } else throw new Error('Expected seed or verify.');
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
} finally {
  await pool.end();
}
