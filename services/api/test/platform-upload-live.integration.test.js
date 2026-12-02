import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { createPrivateAlbumDraft } from '../src/platform/albums.js';
import { createPlatformPool } from '../src/platform/postgres.js';
import { runPlatformMigrations } from '../src/platform/migrations.js';
import { createPlatformStorage } from '../src/platform/storage.js';
import { createPlatformRateLimiter } from '../src/platform/rate-limit.js';
import { createPlatformServer } from '../src/platform/server.js';
import { issueAccessToken } from '../src/platform/auth-crypto.js';
import { dispatchPlatformOutbox } from '../src/platform/outbox.js';
import { createPlatformJobProcessor } from '../src/platform/worker.js';
import { createPlatformRedisConnection, createPlatformQueues, createPlatformWorker } from '../src/platform/queue.js';

const configured = ['PLATFORM_DATABASE_URL', 'PLATFORM_AUTH_SECRET', 'PLATFORM_REDIS_URL', 'PLATFORM_S3_ENDPOINT', 'PLATFORM_S3_BUCKET', 'PLATFORM_S3_ACCESS_KEY_ID', 'PLATFORM_S3_SECRET_ACCESS_KEY'].every(key => process.env[key]);

test('live services: user registration, signed upload, real ingest, moderation and playback bytes', { skip: !configured && 'Requires disposable PostgreSQL, Redis, S3 and ffmpeg.' }, async () => {
  const secret = process.env.PLATFORM_AUTH_SECRET;
  const pool = createPlatformPool();
  const storage = createPlatformStorage();
  const limiter = createPlatformRateLimiter({ secret });
  let server;
  let trackId;
  let queues;
  let worker;
  try {
    await runPlatformMigrations(pool);
    await storage.ensureBucket();
    await limiter.ready();
    server = createPlatformServer({ pool, secret, registrationEnabled: true, uploadsEnabled: true, storage, rateLimiter: limiter, maxUploadBytes: 1024 * 1024 });
    await new Promise((resolve, reject) => { server.once('error', reject); server.listen(0, '127.0.0.1', resolve); });
    const base = `http://127.0.0.1:${server.address().port}`;
    const request = async (url, { token, body, method = 'GET', headers = {} } = {}) => {
      const response = await fetch(`${base}${url}`, { method, headers: { ...(token ? { authorization: `Bearer ${token}` } : {}), ...(body ? { 'content-type': 'application/json' } : {}), ...headers }, body: body ? JSON.stringify(body) : undefined });
      const data = await response.json();
      return { status: response.status, data };
    };
    const suffix = randomUUID();
    const register = await request('/api/v2/auth/register', { method: 'POST', body: { email: `upload-${suffix}@example.test`, password: 'synthetic integration password 123!', displayName: 'Synthetic listener' } });
    assert.equal(register.status, 201, JSON.stringify(register.data));
    const token = register.data.accessToken;
    const me = await request('/api/v2/me', { token });
    assert.equal(me.status, 200);
    assert.equal(me.data.role, 'listener');
    const artist = await request('/api/v2/me/artist', { method: 'POST', token, body: { stageName: `Fixture ${suffix}`, rightsConfirmed: true, offerVersion: 'synthetic-test-v1' } });
    assert.equal(artist.status, 201, JSON.stringify(artist.data));
    // Current API requires an operator-provisioned quota. Do not imply self-service provisioning exists.
    await pool.query('INSERT INTO user_quotas (user_id, storage_limit_bytes, monthly_upload_limit) VALUES ($1, 1048576, 5)', [me.data.id]);
    const generated = spawnSync('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', 'sine=frequency=440:duration=1', '-f', 'mp3', 'pipe:1'], { maxBuffer: 1048576 });
    assert.equal(generated.status, 0, generated.stderr?.toString() || 'ffmpeg unavailable');
    const audio = generated.stdout;
    const title = `Synthetic-${suffix}`;
    const intent = await request('/api/v2/uploads', { method: 'POST', token, headers: { 'idempotency-key': `ci-${suffix}` }, body: { title, artistDisplay: 'Synthetic artist', contentType: 'audio/mpeg', sizeBytes: audio.length } });
    assert.equal(intent.status, 201, JSON.stringify(intent.data));
    trackId = intent.data.trackId;
    const draftInput = { title: 'Synthetic album', artistDisplay: 'Synthetic artist', trackIds: [trackId] };
    await assert.rejects(createPrivateAlbumDraft(pool, { id: randomUUID() }, draftInput), error => error.code === 'not_found' && error.status === 404);
    const draft = await createPrivateAlbumDraft(pool, { id: me.data.id }, draftInput);
    assert.equal(draft.visibility, 'private');
    assert.equal(draft.tracks[0].id, trackId);
    await assert.rejects(createPrivateAlbumDraft(pool, { id: me.data.id }, draftInput), error => error.code === 'album_track_conflict' && error.status === 409);
    const draftCount = await pool.query('SELECT count(*)::int AS n FROM album_drafts WHERE owner_id=$1', [me.data.id]);
    assert.equal(draftCount.rows[0].n, 1, 'conflicting draft transaction must roll back');
    const upload = await fetch(intent.data.upload.url, { method: intent.data.upload.method, headers: intent.data.upload.headers, body: audio });
    assert.equal(upload.status, 200);
    const complete = await request(`/api/v2/uploads/${intent.data.uploadId}/complete`, { method: 'POST', token });
    assert.equal(complete.status, 200, JSON.stringify(complete.data));
    assert.equal(complete.data.status, 'queued');
    const before = await request(`/api/v2/tracks/${trackId}/media`);
    assert.equal(before.status, 404, 'quarantined media must not be publicly readable');
    const pendingOutbox = await pool.query("SELECT id FROM platform_outbox WHERE aggregate_id = $1 AND topic = 'ingest.requested'", [trackId]);
    assert.equal(pendingOutbox.rows.length, 1);
    const prefix = `vision-upload-it-${randomUUID()}`;
    const redis = createPlatformRedisConnection();
    queues = createPlatformQueues({ connection: redis, prefix });
    await Promise.all([queues.queue.waitUntilReady(), queues.deadLetterQueue.waitUntilReady(), queues.events.waitUntilReady()]);
    worker = createPlatformWorker({ connection: redis, prefix, deadLetterQueue: queues.deadLetterQueue, processor: createPlatformJobProcessor({ pool, storage, maxUploadBytes: 1024 * 1024 }), concurrency: 1 });
    await worker.waitUntilReady();
    await dispatchPlatformOutbox(pool, queues.queue);
    const job = await queues.queue.getJob(String(pendingOutbox.rows[0].id));
    assert.ok(job, 'outbox must deliver the ingest job to Redis');
    const result = await job.waitUntilFinished(queues.events, 60_000);
    assert.equal(result.status, 'quarantine_ready');
    assert.equal(result.fingerprint, 'not_configured');
    const hidden = await request(`/api/v2/catalog?q=${encodeURIComponent(title)}`);
    assert.equal(hidden.data.items.some(item => item.id === trackId), false);
    const submit = await request(`/api/v2/tracks/${trackId}/publish`, { method: 'POST', token, body: { rightsConfirmed: true, offerVersion: 'synthetic-test-v1' } });
    assert.equal(submit.status, 202, JSON.stringify(submit.data));
    const moderator = (await pool.query("INSERT INTO users (display_name, primary_role) VALUES ('Synthetic moderator', 'moderator') RETURNING id")).rows[0];
    const modToken = issueAccessToken(moderator.id, secret).token;
    const queue = await request('/api/v2/moderation/queue', { token: modToken });
    const pending = queue.data.items.find(item => item.trackId === trackId);
    assert.ok(pending, 'submitted track must appear in moderation queue');
    const approval = await request(`/api/v2/moderation/${pending.id}/decision`, { method: 'POST', token: modToken, body: { decision: 'approve', reason: 'Synthetic integration test' } });
    assert.equal(approval.status, 200, JSON.stringify(approval.data));
    const catalog = await request(`/api/v2/catalog?q=${encodeURIComponent(title)}`);
    assert.equal(catalog.data.items.some(item => item.id === trackId), true);
    const media = await request(`/api/v2/tracks/${trackId}/media?codec=original`);
    assert.equal(media.status, 200, JSON.stringify(media.data));
    const fetched = await fetch(media.data.url);
    assert.equal(fetched.status, 200);
    assert.deepEqual(Buffer.from(await fetched.arrayBuffer()), audio);
    const partial = await fetch(media.data.url, { headers: { range: 'bytes=0-31' } });
    assert.equal(partial.status, 206);
    assert.deepEqual(Buffer.from(await partial.arrayBuffer()), audio.subarray(0, 32));
  } finally {
    if (server?.listening) await new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
    if (worker) await worker.close();
    if (queues) {
      await queues.queue.obliterate({ force: true });
      await queues.deadLetterQueue.obliterate({ force: true });
      await queues.close();
    }
    if (trackId) {
      const objects = await pool.query('SELECT object_key FROM media_objects WHERE track_id = $1', [trackId]);
      for (const row of objects.rows) await storage.deleteObject(row.object_key).catch(() => {});
    }
    await limiter.close();
    await storage.close();
    await pool.end();
  }
});
