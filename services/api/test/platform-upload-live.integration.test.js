import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { JSDOM } from 'jsdom';
import sharp from 'sharp';
import { grantAlbumAccountAccess, getAccountSharedAlbum } from '../src/platform/album-account-access.js';
import { createPrivateAlbumDraft, getPrivateAlbumDraft, deletePrivateAlbumDraft } from '../src/platform/albums.js';
import { createFamilyRegistrationInvitation } from '../src/platform/family-registration.js';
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
    server = createPlatformServer({ pool, secret, registrationEnabled: true, familyInvitationsEnabled: true, uploadsEnabled: true, albumDraftsEnabled: true, familyUiEnabled: true, storage, rateLimiter: limiter, maxUploadBytes: 1024 * 1024 });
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
    assert.equal((await request('/api/v2/album-drafts', { method: 'POST', body: draftInput })).status, 401);
    assert.equal((await request('/api/v2/album-drafts', { method: 'POST', token, body: { ...draftInput, ownerId: me.data.id } })).status, 400);
    const created = await request('/api/v2/album-drafts', { method: 'POST', token, body: draftInput });
    assert.equal(created.status, 201, JSON.stringify(created.data));
    const draft = created.data;
    assert.equal(draft.visibility, 'private');
    assert.equal(draft.tracks[0].id, trackId);
    const firstCover = await sharp({ create: { width: 25, height: 25, channels: 3, background: '#334455' } }).png().toBuffer();
    const putCover = await fetch(`${base}/api/v2/album-drafts/${draft.id}/cover`, { method: 'PUT', headers: { authorization: `Bearer ${token}`, 'content-type': 'image/png' }, body: firstCover });
    assert.equal(putCover.status, 200);

    const second = await request('/api/v2/auth/register', { method: 'POST', body: { email: `other-${suffix}@example.test`, password: 'synthetic integration password 123!', displayName: 'Other listener' } });
    assert.equal(second.status, 201);
    const listener = { id: second.data.user.id };
    const accountGrant = { recipientId: listener.id, rightsConfirmed: true, durationDays: 7 };
    await assert.rejects(grantAlbumAccountAccess(pool, listener, draft.id, accountGrant), error => error.code === 'invalid_input');
    const accessPath = `/api/v2/album-drafts/${draft.id}/access`;
    const sharedPath = `/api/v2/shared-albums/${draft.id}`;
    const privateMediaPath = `${sharedPath}/tracks/${trackId}/media`;
    assert.equal((await request(accessPath, { method: 'POST', token: second.data.accessToken, body: { ...accountGrant, recipientId: me.data.id } })).status, 404);
    assert.equal((await request(accessPath, { method: 'POST', token, body: { ...accountGrant, rightsConfirmed: false } })).status, 400);
    assert.equal((await request(accessPath, { method: 'POST', token, body: accountGrant })).status, 200);
    await assert.rejects(getAccountSharedAlbum(pool, listener, draft.id), error => error.code === 'not_found');
    assert.equal((await request(sharedPath, { token: second.data.accessToken })).status, 404);
    assert.deepEqual((await request('/api/v2/shared-albums', { token: second.data.accessToken })).data.items, []);
    assert.equal((await fetch(`${base}${sharedPath}/cover`, { headers: { authorization: `Bearer ${second.data.accessToken}` } })).status, 404);
    assert.equal((await request(privateMediaPath, { token: second.data.accessToken })).status, 404);


    assert.equal((await request(`/api/v2/album-drafts/${draft.id}`, { token: second.data.accessToken })).status, 404);
    assert.equal((await request(`/api/v2/album-drafts/${draft.id}`, { method: 'DELETE', token: second.data.accessToken })).status, 404);
    assert.equal((await request('/api/v2/album-drafts', { method: 'POST', token: second.data.accessToken, body: draftInput })).status, 404);
    assert.equal((await request('/api/v2/album-drafts', { method: 'POST', token, body: draftInput })).status, 409);
    const ownerList = await request('/api/v2/album-drafts?limit=1', { token });
    assert.equal(ownerList.status, 200);
    assert.deepEqual(ownerList.data.items.map(item => item.id), [draft.id]);
    assert.equal(ownerList.data.nextCursor, null);
    assert.deepEqual((await request('/api/v2/album-drafts', { token: second.data.accessToken })).data.items, []);
    assert.equal((await request(`/api/v2/album-drafts?after=${draft.id}`, { token: second.data.accessToken })).status, 400);
    const nextIntent = await request('/api/v2/uploads', { method: 'POST', token, headers: { 'idempotency-key': `ci-second-${suffix}` }, body: { title: 'Second synthetic', artistDisplay: 'Synthetic artist', contentType: 'audio/mpeg', sizeBytes: audio.length } });
    assert.equal(nextIntent.status, 201, JSON.stringify(nextIntent.data));
    const secondDraft = await request('/api/v2/album-drafts', { method: 'POST', token, body: { ...draftInput, trackIds: [nextIntent.data.trackId] } });
    assert.equal(secondDraft.status, 201, JSON.stringify(secondDraft.data));
    // Different microseconds must survive cursor conversion through the API.
    await pool.query("UPDATE album_drafts SET created_at='2026-01-01 00:00:00.000001+00' WHERE id=$1", [draft.id]);
    await pool.query("UPDATE album_drafts SET created_at='2026-01-01 00:00:00.000002+00' WHERE id=$1", [secondDraft.data.id]);
    const firstPage = await request('/api/v2/album-drafts?limit=1', { token });
    assert.deepEqual(firstPage.data.items.map(item => item.id), [secondDraft.data.id]);
    assert.equal(firstPage.data.nextCursor, secondDraft.data.id);
    const nextPage = await request(`/api/v2/album-drafts?limit=1&after=${firstPage.data.nextCursor}`, { token });
    assert.deepEqual(nextPage.data.items.map(item => item.id), [draft.id]);
    assert.equal(nextPage.data.nextCursor, null);
    assert.equal((await request(`/api/v2/album-drafts/${secondDraft.data.id}`, { method: 'DELETE', token })).status, 200);
    assert.equal((await request(`/api/v2/album-drafts?after=${secondDraft.data.id}`, { token })).status, 400);

    const httpRead = await request(`/api/v2/album-drafts/${draft.id}`, { token });
    assert.equal(httpRead.status, 200);
    assert.equal(httpRead.data.tracks[0].id, trackId);
    await assert.rejects(createPrivateAlbumDraft(pool, { id: me.data.id }, draftInput), error => error.code === 'album_track_conflict' && error.status === 409);
    const draftCount = await pool.query('SELECT count(*)::int AS n FROM album_drafts WHERE owner_id=$1', [me.data.id]);
    assert.equal(draftCount.rows[0].n, 1, 'conflicting draft transaction must roll back');
    const loadedDraft = await getPrivateAlbumDraft(pool, { id: me.data.id }, draft.id);
    assert.deepEqual(loadedDraft.tracks.map(t => [t.id, t.position, t.status, t.visibility]), [[trackId, 1, 'quarantine', 'private']]);
    const stranger = { id: randomUUID() };
    await assert.rejects(getPrivateAlbumDraft(pool, stranger, draft.id), error => error.code === 'not_found' && error.status === 404);
    await assert.rejects(deletePrivateAlbumDraft(pool, stranger, draft.id), error => error.code === 'not_found' && error.status === 404);
    const proxyPath = `${base}/api/v2/uploads/${intent.data.uploadId}/content`;
    const strangerUpload = await fetch(proxyPath, { method: 'PUT', headers: { authorization: `Bearer ${second.data.accessToken}`, 'content-type': 'audio/mpeg' }, body: audio });
    assert.equal(strangerUpload.status, 403);
    const badType = await fetch(proxyPath, { method: 'PUT', headers: { authorization: `Bearer ${token}`, 'content-type': 'audio/wav' }, body: audio });
    assert.equal(badType.status, 400);
    const shortUpload = await fetch(proxyPath, { method: 'PUT', headers: { authorization: `Bearer ${token}`, 'content-type': 'audio/mpeg' }, body: audio.subarray(1) });
    assert.equal(shortUpload.status, 400);
    const sameOrigin = await fetch(proxyPath, { method: 'PUT', headers: { authorization: `Bearer ${token}`, 'content-type': 'audio/mpeg' }, body: audio });
    assert.equal(sameOrigin.status, 200);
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
    assert.equal((await request(sharedPath)).status, 401);
    assert.equal((await request(sharedPath, { token })).status, 404);
    const sharedCover = await fetch(`${base}${sharedPath}/cover`, { headers: { authorization: `Bearer ${second.data.accessToken}` } });
    assert.equal(sharedCover.status, 200);
    assert.equal((await sharp(Buffer.from(await sharedCover.arrayBuffer())).metadata()).format, 'jpeg');
    assert.equal((await fetch(`${base}${sharedPath}/cover`, { headers: { authorization: `Bearer ${token}` } })).status, 404);
    assert.deepEqual((await request('/api/v2/shared-albums', { token: second.data.accessToken })).data.items.map(item => item.id), [draft.id]);
    assert.deepEqual((await request('/api/v2/shared-albums', { token })).data.items, []);
    const sharedHttp = await request(sharedPath, { token: second.data.accessToken });
    assert.equal(sharedHttp.status, 200);
    assert.equal(sharedHttp.data.tracks[0].id, trackId);
    assert.equal((await request(`${sharedPath}/tracks/${randomUUID()}/media`, { token: second.data.accessToken })).status, 404);
    assert.equal((await request(`${privateMediaPath}?codec=original`, { token: second.data.accessToken })).status, 400);
    const proxyMedia = await request(`${privateMediaPath}?transport=proxy`, { token: second.data.accessToken });
    assert.equal(proxyMedia.status, 200);
    assert.match(proxyMedia.data.url, /^\/api\/v2\/shared-albums\//);
    assert.equal((await fetch(base + proxyMedia.data.url + 'x')).status, 404);
    assert.equal((await fetch(base + proxyMedia.data.url, { headers: { range: 'bytes=0-31,32-40' } })).status, 416);
    const privateMedia = await request(privateMediaPath, { token: second.data.accessToken });
    assert.equal(privateMedia.status, 200, JSON.stringify(privateMedia.data));
    assert.equal(privateMedia.data.codec, 'aac');
    const privateResponse = await fetch(privateMedia.data.url);
    assert.equal(privateResponse.status, 200);
    const privateAudio = Buffer.from(await privateResponse.arrayBuffer());
    const decoded = spawnSync('ffmpeg', ['-v', 'error', '-i', 'pipe:0', '-f', 'null', '-'], { input: privateAudio, maxBuffer: 1048576 });
    assert.equal(decoded.status, 0, decoded.stderr?.toString());
    const proxyRange = await fetch(base + proxyMedia.data.url, { headers: { range: 'bytes=0-31' } });
    assert.equal(proxyRange.status, 206);
    assert.deepEqual(Buffer.from(await proxyRange.arrayBuffer()), privateAudio.subarray(0, 32));
    const privateRange = await fetch(privateMedia.data.url, { headers: { range: 'bytes=0-31' } });
    assert.equal(privateRange.status, 206);
    assert.deepEqual(Buffer.from(await privateRange.arrayBuffer()), privateAudio.subarray(0, 32));
    // Exercise the delivered browser script against the real API using a DOM
    // emulator; native browser decoding and networking are checked separately.
    const html = await (await fetch(`${base}/family`)).text();
    const script = await (await fetch(`${base}/family/app.mjs`)).text();
    const dom = new JSDOM(html, { url: `${base}/family?album=${draft.id}`, runScripts: 'outside-only' });
    try {
      const win = dom.window;
      win.HTMLMediaElement.prototype.pause = function () {};
      win.HTMLMediaElement.prototype.load = function () {};
      win.HTMLMediaElement.prototype.play = async function () {};
      const waitFor = (predicate) => new Promise((resolve, reject) => {
        let observer;
        const timer = setTimeout(() => { observer?.disconnect(); reject(new Error('Timed out waiting for listener UI')); }, 15000);
        const check = () => {
          if (predicate()) { clearTimeout(timer); observer?.disconnect(); resolve(); }
        };
        observer = new win.MutationObserver(check);
        observer.observe(win.document.body, { subtree: true, childList: true, attributes: true, characterData: true });
        check();
      });
      win.fetch = (url, options) => fetch(new URL(url, base), options);
      win.eval(script);
      const form = win.document.getElementById('login-form');
      form.elements.email.value = `other-${suffix}@example.test`;
      form.elements.password.value = 'synthetic integration password 123!';
      form.dispatchEvent(new win.Event('submit', { bubbles: true, cancelable: true }));
      await waitFor(() => Boolean(win.document.querySelector('#tracks button')));
      assert.equal(win.document.getElementById('album-title').textContent, draftInput.title);
      assert.equal(win.document.getElementById('login-form').elements.password.value, '');
      assert.equal(win.localStorage.length, 0);
      win.document.querySelector('#tracks button').click();
      await waitFor(() => win.document.getElementById('audio').hasAttribute('src'));
      const source = win.document.getElementById('audio').src;
      assert.ok(source, 'listener player should request a URL for the chosen track');
      assert.equal((await fetch(source, { headers: { range: 'bytes=0-31' } })).status, 206);
      win.document.getElementById('logout').click();
      assert.equal(win.document.getElementById('audio').hasAttribute('src'), false);
    } finally { dom.window.close(); }
    const sharedPreview = await getAccountSharedAlbum(pool, listener, draft.id);
    assert.deepEqual(sharedPreview.tracks.map(t => t.id), [trackId]);
    await assert.rejects(getAccountSharedAlbum(pool, { id: randomUUID() }, draft.id), error => error.code === 'not_found');
    const claimId = (await pool.query("INSERT INTO rights_claims (track_id, status) VALUES ($1, 'open') RETURNING id", [trackId])).rows[0].id;
    await assert.rejects(getAccountSharedAlbum(pool, listener, draft.id), error => error.code === 'not_found');
    assert.equal((await request(privateMediaPath, { token: second.data.accessToken })).status, 404);
    assert.equal((await fetch(base + proxyMedia.data.url)).status, 404);
    await pool.query("UPDATE rights_claims SET status='rejected' WHERE id=$1", [claimId]);
    assert.equal((await request(`${accessPath}/${listener.id}`, { method: 'DELETE', token: second.data.accessToken })).status, 404);
    assert.equal((await request(`${accessPath}/${listener.id}`, { method: 'DELETE', token })).status, 200);
    await assert.rejects(getAccountSharedAlbum(pool, listener, draft.id), error => error.code === 'not_found');
    assert.equal((await request(privateMediaPath, { token: second.data.accessToken })).status, 404);
    assert.equal((await request(sharedPath, { token: second.data.accessToken })).status, 404);
    assert.equal((await fetch(base + proxyMedia.data.url)).status, 404);
    assert.deepEqual((await request('/api/v2/shared-albums', { token: second.data.accessToken })).data.items, []);
    assert.equal((await fetch(`${base}${sharedPath}/cover`, { headers: { authorization: `Bearer ${second.data.accessToken}` } })).status, 404);
    // Signed S3 URLs cannot be retroactively revoked; this limitation is documented.
    assert.equal((await fetch(privateMedia.data.url, { headers: { range: 'bytes=0-31' } })).status, 206);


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
    const afterApproval = await getPrivateAlbumDraft(pool, { id: me.data.id }, draft.id);
    assert.equal(afterApproval.tracks[0].visibility, 'public', 'read reflects later track transitions; it must not imply album publication');
    assert.equal((await request(`/api/v2/album-drafts/${draft.id}`, { method: 'DELETE', token })).status, 200);
    await assert.rejects(getPrivateAlbumDraft(pool, { id: me.data.id }, draft.id), error => error.code === 'not_found' && error.status === 404);
    assert.equal((await pool.query('SELECT count(*)::int AS n FROM tracks WHERE id=$1', [trackId])).rows[0].n, 1, 'deleting a draft must not delete the track');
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
    // A new listener chooses to register in the UI, sets their own password,
    // and receives no persisted client session. This does not open registration in production.
    const registrationDom = new JSDOM(html, { url: `${base}/family`, runScripts: 'outside-only' });
    try {
      const win = registrationDom.window;
      win.fetch = (url, options) => fetch(new URL(url, base), options);
      win.eval(script);
      const form = win.document.getElementById('register-form');
      const invite = await createFamilyRegistrationInvitation(pool, { storageLimitBytes: 1048576, monthlyUploadLimit: 5, expiresInHours: 1 });
      form.elements.invitationCode.value = invite.code;
      form.elements.displayName.value = 'Self registered listener';
      form.elements.email.value = `self-${suffix}@example.test`;
      form.elements.password.value = 'self chosen synthetic password 123!';
      const registered = new Promise((resolve, reject) => {
        const timer = setTimeout(() => { observer.disconnect(); reject(new Error(`Registration UI failed: ${win.document.getElementById('status').textContent}`)); }, 15000);
        const observer = new win.MutationObserver(() => {
          if (win.document.getElementById('status').textContent.startsWith('Аккаунт создан.')) { clearTimeout(timer); observer.disconnect(); resolve(); }
        });
        observer.observe(win.document.getElementById('status'), { childList: true, characterData: true, subtree: true });
      });
      form.dispatchEvent(new win.Event('submit', { bubbles: true, cancelable: true }));
      await registered;
      assert.equal(form.elements.password.value, '');
      assert.equal(win.localStorage.length, 0);
      assert.equal(win.document.getElementById('album-panel').hidden, true);
      const selfLogin = await request('/api/v2/auth/login', { method: 'POST', body: { email: `self-${suffix}@example.test`, password: 'self chosen synthetic password 123!' } });
      assert.equal(selfLogin.status, 200);
      await request('/api/v2/auth/logout', { method: 'POST', body: { refreshToken: selfLogin.data.refreshToken } });
    } finally { registrationDom.window.close(); }

    // Real PostgreSQL serializes competing redemptions; exactly one user wins.
    const raceInvite = await createFamilyRegistrationInvitation(pool, { storageLimitBytes: 4096, monthlyUploadLimit: 2, expiresInHours: 1 });
    const race = await Promise.all(['one', 'two'].map(n => request('/api/v2/auth/register-invited', { method: 'POST', body: { email: `race-${n}-${suffix}@example.test`, password: 'self chosen synthetic password 123!', displayName: 'Race listener', invitationCode: raceInvite.code } })));
    assert.deepEqual(race.map(r => r.status).sort(), [201, 403]);
    const winner = race.find(r => r.status === 201);
    const winnerQuota = await pool.query('SELECT storage_limit_bytes, monthly_upload_limit FROM user_quotas WHERE user_id=$1', [winner.data.user.id]);
    assert.equal(Number(winnerQuota.rows[0].storage_limit_bytes), 4096);
    assert.equal(winnerQuota.rows[0].monthly_upload_limit, 2);
    await request('/api/v2/auth/logout', { method: 'POST', body: { refreshToken: winner.data.refreshToken } });

    // Owner UI against real API/storage; jsdom emulates DOM, not browser CORS or playback.
    const ownerDom = new JSDOM(html, { url: `${base}/family`, runScripts: 'outside-only' });
    try {
      const win = ownerDom.window;
      win.HTMLMediaElement.prototype.pause = function () {};
      win.HTMLMediaElement.prototype.load = function () {};
      win.HTMLMediaElement.prototype.play = async function () {};
      const waitFor = (predicate) => new Promise((resolve, reject) => {
        let observer;
        const timer = setTimeout(() => { observer?.disconnect(); reject(new Error(`Timed out in owner UI: ${win.document.getElementById('status').textContent}`)); }, 120000);
        const check = () => { if (predicate()) { clearTimeout(timer); observer?.disconnect(); resolve(); } };
        observer = new win.MutationObserver(check);
        observer.observe(win.document.body, { subtree: true, childList: true, attributes: true, characterData: true });
        check();
      });
      win.fetch = async (url, options) => {
        if (options?.body instanceof win.File) {
          const file = options.body;
          const bytes = await new Promise((resolve, reject) => {
            const reader = new win.FileReader();
            reader.onload = () => resolve(Buffer.from(reader.result));
            reader.onerror = () => reject(new Error('Fixture file read failed'));
            reader.readAsArrayBuffer(file);
          });
          return fetch(new URL(url, base), { ...options, body: bytes });
        }
        return fetch(new URL(url, base), options);
      };
      win.eval(script);
      const loginForm = win.document.getElementById('login-form');
      loginForm.elements.email.value = `upload-${suffix}@example.test`;
      loginForm.elements.password.value = 'synthetic integration password 123!';
      loginForm.dispatchEvent(new win.Event('submit', { bubbles: true, cancelable: true }));
      await waitFor(() => !win.document.getElementById('album-panel').hidden);
      const form = win.document.getElementById('upload-form');
      form.elements.title.value = 'UI synthetic album';
      form.elements.artist.value = `Fixture ${suffix}`;
      form.elements.privateAlbum.checked = true;
      form.elements.recipient.value = `other-${suffix}@example.test`;
      form.elements.rights.checked = true;
      const coverPng = await sharp({ create: { width: 24, height: 24, channels: 3, background: '#123456' } }).png().toBuffer();
      Object.defineProperty(form.elements.cover, 'files', { value: [new win.File([coverPng], 'cover.png', { type: 'image/png' })] });
      Object.defineProperty(form.elements.files, 'files', { value: [new win.File([audio], 'first.mp3', { type: 'audio/mpeg' }), new win.File([audio], 'second.mp3', { type: 'audio/mpeg' })] });
      form.dispatchEvent(new win.Event('submit', { bubbles: true, cancelable: true }));
      await waitFor(() => !win.document.getElementById('share-result').hidden);
      const albumUrl = new URL(win.document.getElementById('share-link').value);
      const createdId = albumUrl.searchParams.get('album');
      const createdAlbum = await request(`/api/v2/album-drafts/${createdId}`, { token });
      assert.equal(createdAlbum.status, 200);
      assert.deepEqual(createdAlbum.data.tracks.map(t => t.position), [1, 2]);
      const cover = await fetch(`${base}/api/v2/album-drafts/${createdId}/cover`, { headers: { authorization: `Bearer ${token}` } });
      assert.equal(cover.status, 200);
      assert.equal((await sharp(Buffer.from(await cover.arrayBuffer())).metadata()).format, 'jpeg');
      assert.equal((await fetch(`${base}/api/v2/album-drafts/${createdId}/cover`, { headers: { authorization: `Bearer ${second.data.accessToken}` } })).status, 404);
      await assert.rejects(getAccountSharedAlbum(pool, listener, createdId), error => error.code === 'not_found', 'unprocessed album must not be accessible yet');
      // The owner can find an existing draft again and revoke/regrant after
      // the original upload form is no longer available.
      win.document.getElementById('refresh-drafts').click();
      const savedForm = win.document.getElementById('draft-access-form');
      await waitFor(() => Array.from(savedForm.elements.albumId.options).some(o => o.value === createdId));
      savedForm.elements.albumId.value = createdId;
      savedForm.elements.recipient.value = `other-${suffix}@example.test`;
      const revoked = new Promise(resolve => {
        const observer = new win.MutationObserver(() => {
          if (win.document.getElementById('status').textContent.startsWith('Доступ отозван.')) { observer.disconnect(); resolve(); }
        });
        observer.observe(win.document.getElementById('status'), { subtree: true, childList: true, characterData: true });
      });
      win.document.getElementById('revoke-draft').click();
      await Promise.race([revoked, new Promise((_, reject) => setTimeout(() => reject(new Error('Timed out revoking restored draft')), 15000))]);
      const revokedGrant = await pool.query('SELECT revoked_at FROM album_draft_account_grants WHERE album_id=$1 AND recipient_id=$2', [createdId, listener.id]);
      assert.ok(revokedGrant.rows[0].revoked_at);
      savedForm.elements.rights.checked = true;
      savedForm.dispatchEvent(new win.Event('submit', { bubbles: true, cancelable: true }));
      await waitFor(() => !win.document.getElementById('draft-share-result').hidden);
      assert.equal(new URL(win.document.getElementById('draft-share-link').value).searchParams.get('album'), createdId);

    } finally { ownerDom.window.close(); }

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
