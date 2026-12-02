#!/usr/bin/env node
// CI-only synthetic smoke for a disposable local Compose project. Never use on
// a personal installation: it creates accounts, invitations and media.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { setTimeout as delay } from 'node:timers/promises';

if (process.env.PLATFORM_DISPOSABLE_SMOKE !== '1') throw new Error('Refusing to create synthetic accounts or media outside the disposable CI stack.');

const base = 'http://127.0.0.1:4400';
function issue() {
  const p = spawnSync(process.execPath, ['scripts/platform-local.mjs', 'family-invite'], { encoding: 'utf8' });
  assert.equal(p.status, 0, 'local invitation command failed');
  const code = p.stdout.trim();
  assert.match(code, /^[A-Za-z0-9_-]{43}$/);
  return code;
}
function fixture(args) {
  const p = spawnSync('docker', ['compose', '--env-file', '.env.platform.local', '-f', 'compose.platform.local.yml', 'exec', '-T', 'api', ...args], { maxBuffer: 4 * 1024 * 1024 });
  assert.equal(p.status, 0, 'synthetic fixture command failed');
  return p.stdout;
}
async function json(path, { token, method = 'GET', body, headers = {} } = {}) {
  const response = await fetch(base + path, { method, headers: { ...headers, ...(token ? { authorization: `Bearer ${token}` } : {}), ...(body ? { 'content-type': 'application/json' } : {}) }, ...(body ? { body: JSON.stringify(body) } : {}) });
  const data = await response.json();
  return { status: response.status, data };
}
const suffix = randomUUID();
const password = 'synthetic local password only 123!';
assert.equal((await fetch(base + '/family')).status, 200);
assert.equal((await json('/api/v2/auth/register', { method: 'POST', body: { email: `open-${suffix}@example.test`, displayName: 'Open', password } })).status, 403);
async function register(name) {
  const code = issue();
  const result = await json('/api/v2/auth/register-invited', { method: 'POST', body: { email: `${name}-${suffix}@example.test`, displayName: name, password, invitationCode: code } });
  assert.equal(result.status, 201, 'invited self-registration failed');
  return result.data;
}
const owner = await register('owner');
const listener = await register('listener');
const token = owner.accessToken;
assert.equal((await json('/api/v2/me/artist', { method: 'POST', token, body: { stageName: `synthetic-${suffix}`, rightsConfirmed: true, offerVersion: 'synthetic-test-v1' } })).status, 201);
const audio = fixture(['ffmpeg', '-v', 'error', '-f', 'lavfi', '-i', 'sine=frequency=440:duration=1', '-f', 'mp3', 'pipe:1']);
const cover = fixture(['node', '--input-type=module', '-e', "import sharp from 'sharp';process.stdout.write(await sharp({create:{width:24,height:24,channels:3,background:'#123456'}}).png().toBuffer());"]);
const intent = await json('/api/v2/uploads', { method: 'POST', token, headers: { 'idempotency-key': randomUUID() }, body: { title: 'Synthetic track', artistDisplay: 'Synthetic artist', contentType: 'audio/mpeg', sizeBytes: audio.length } });
assert.equal(intent.status, 201);
const uploaded = await fetch(`${base}/api/v2/uploads/${intent.data.uploadId}/content`, { method: 'PUT', headers: { authorization: `Bearer ${token}`, 'content-type': 'audio/mpeg' }, body: audio });
assert.equal(uploaded.status, 200);
assert.equal((await json(`/api/v2/uploads/${intent.data.uploadId}/complete`, { method: 'POST', token })).status, 200);
const draft = await json('/api/v2/album-drafts', { method: 'POST', token, body: { title: 'Synthetic album', artistDisplay: 'Synthetic artist', trackIds: [intent.data.trackId] } });
assert.equal(draft.status, 201);
assert.equal((await fetch(`${base}/api/v2/album-drafts/${draft.data.id}/cover`, { method: 'PUT', headers: { authorization: `Bearer ${token}`, 'content-type': 'image/png' }, body: cover })).status, 200);
const access = `/api/v2/album-drafts/${draft.data.id}/access`;
assert.equal((await json(access, { method: 'POST', token, body: { recipientId: listener.user.id, rightsConfirmed: true, durationDays: 7 } })).status, 200);
const shared = `/api/v2/shared-albums/${draft.data.id}`;
let ready = false;
for (let i = 0; i < 60; i++) {
  const r = await json(shared, { token: listener.accessToken });
  if (r.status === 200) { ready = true; break; }
  assert.equal(r.status, 404);
  await delay(1000);
}
assert.equal(ready, true, 'worker did not finish processing within 60 seconds');
assert.equal((await fetch(base + shared + '/cover', { headers: { authorization: `Bearer ${listener.accessToken}` } })).status, 200);
const media = await json(`${shared}/tracks/${intent.data.trackId}/media?transport=proxy`, { token: listener.accessToken });
assert.equal(media.status, 200);
const range = await fetch(base + media.data.url, { headers: { range: 'bytes=0-31' } });
assert.equal(range.status, 206);
assert.equal((await range.arrayBuffer()).byteLength, 32);
assert.equal((await json(`${access}/${listener.user.id}`, { method: 'DELETE', token })).status, 200);
assert.equal((await fetch(base + media.data.url)).status, 404);
console.log('Disposable local family stack: self-registration, quota, upload, cover, worker, playback and revocation passed.');
