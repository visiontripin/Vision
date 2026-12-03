import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { JSDOM } from 'jsdom';

const html = await readFile(new URL('../src/platform/family-web/index.html', import.meta.url), 'utf8');
const script = await readFile(new URL('../src/platform/family-web/app.mjs', import.meta.url), 'utf8');
const albumId = 'abc12345-1111-4111-8111-111111111111';
const trackId = 'abc12345-2222-4222-8222-222222222222';
const accountId = 'abc12345-3333-4333-8333-333333333333';
const tick = () => new Promise(resolve => setTimeout(resolve, 0));

function fixture({ logoutFails = false, origin = 'https://private.test', uploader = false, uploadFailsOnce = false, registrationDisabled = false, rateLimitOnce = false, remoteBackend = false, twoTracks = false, denyNext = false } = {}) {
  const dom = new JSDOM(html, { url: `${origin}/family?album=${albumId}`, runScripts: 'outside-only' });
  const { window } = dom;
  const calls = [];
  let failedUpload = false;
  let rateLimited = false;
  window.URL.createObjectURL = () => 'blob:https://private.test/cover';
  window.URL.revokeObjectURL = () => {};
  window.HTMLMediaElement.prototype.pause = function () {};
  window.HTMLMediaElement.prototype.load = function () {};
  window.HTMLMediaElement.prototype.play = async function () {};
  window.fetch = async (url, options) => {
    const rawUrl = url;
    if (remoteBackend && typeof url === 'string' && url.startsWith('https://family.example.test/')) url = url.slice('https://family.example.test'.length);
    calls.push({ url, options, rawUrl });
    let data;
    if (url === '/api/v2/auth/register-invited' || url === '/api/v2/auth/register') {
      if (registrationDisabled) return { ok: false, status: 403 };
      data = { accessToken: 'registered-access', refreshToken: 'registered-refresh', user: { id: accountId } };
    } else if (url === '/api/v2/auth/login') data = { accessToken: 'access-secret', refreshToken: 'refresh-secret', user: { id: accountId, displayName: '<b>Listener</b>', role: uploader ? 'artist' : 'listener' } };
    else if (url === '/api/v2/auth/logout') {
      if (logoutFails) return { ok: false, status: 503 };
      data = { ok: true };
    } else if (url === '/api/v2/shared-albums?limit=50') data = { items: [{ id: albumId, title: '<shared>', artistDisplay: 'Artist' }], nextCursor: null };
    else if (url === '/api/v2/album-drafts?limit=50') data = { items: [{ id: albumId, title: '<unsafe>', artistDisplay: 'Artist' }], nextCursor: accountId };
    else if (url === `/api/v2/album-drafts?limit=50&after=${accountId}`) data = { items: [{ id: trackId, title: 'Another', artistDisplay: 'Artist' }], nextCursor: null };
    else if (url === '/api/v2/uploads') {
      if (rateLimitOnce && !rateLimited) { rateLimited = true; return { ok: false, status: 429, headers: { get: () => '1' } }; }
      const payload = JSON.parse(options.body);
      const isFirst = payload.title === 'one';
      data = { uploadId: isFirst ? 'upload-one' : 'upload-two', trackId: isFirst ? trackId : accountId, upload: { url: `https://private-storage.test/${payload.title}`, method: 'PUT' } };
    } else if (String(url).startsWith('/api/v2/uploads/') && String(url).endsWith('/content')) {
      if (uploadFailsOnce && String(url).includes('upload-two') && !failedUpload) { failedUpload = true; return { ok: false, status: 503 }; }
      return { ok: true, status: 200 };
    } else if (String(url).startsWith('/api/v2/uploads/') && String(url).endsWith('/complete')) data = { status: 'queued' };
    else if (url === '/api/v2/album-drafts') data = { id: albumId };
    else if (url === `/api/v2/album-drafts/${albumId}/audience`) data = { audience: JSON.parse(options.body).audience };
    else if (url === `/api/v2/album-drafts/${albumId}/cover`) return { ok: true, status: 200 };
    else if (url === `/api/v2/shared-albums/${albumId}/cover`) return { ok: true, status: 200, headers: { get: () => 'image/jpeg' }, blob: async () => new window.Blob(['image'], { type: 'image/jpeg' }) };
    else if (url === `/api/v2/album-drafts/${albumId}/access`) data = { ok: true };
    else if (url === `/api/v2/album-drafts/${albumId}/access/${trackId}`) data = { ok: true };
    else if (url === `/api/v2/shared-albums/${albumId}`) data = { id: albumId, title: '<img src=x onerror=alert(1)>', artistDisplay: 'Artist', tracks: [{ id: trackId, position: 1, title: '<script>bad()</script>' }, ...(twoTracks ? [{ id: accountId, position: 2, title: 'Second' }] : [])] };
    else if (url === `/api/v2/shared-albums/${albumId}/tracks/${trackId}/media?transport=proxy`) data = { url: `/api/v2/shared-albums/${albumId}/tracks/${trackId}/stream?ticket=secret` };
    else if (url === `/api/v2/shared-albums/${albumId}/tracks/${accountId}/media?transport=proxy`) {
      if (denyNext) return { ok: false, status: 404 };
      data = { url: `/api/v2/shared-albums/${albumId}/tracks/${accountId}/stream?ticket=next-secret` };
    }
    else throw new Error(`unexpected URL ${url}`);
    return { ok: true, status: 200, json: async () => data };
  };
  window.eval(remoteBackend ? script.replace('const backendOrigin = location.origin;', 'const backendOrigin = "https://family.example.test";') : script);
  return { window, document: window.document, calls, close: () => window.close() };
}

async function login(f) {
  const form = f.document.getElementById('login-form');
  form.elements.email.value = 'listener@example.test';
  form.elements.password.value = 'fixture-password';
  form.dispatchEvent(new f.window.Event('submit', { bubbles: true, cancelable: true }));
  await tick(); await tick();
}

test('private listener signs in, opens invitation and plays only after a fresh media request', async () => {
  const f = fixture();
  try {
    await login(f);
    assert.equal(f.document.getElementById('login-panel').hidden, true);
    assert.equal(f.document.getElementById('album-panel').hidden, false);
    assert.equal(f.document.getElementById('login-form').elements.password.value, '');
    assert.equal(f.document.getElementById('album-title').textContent, '<img src=x onerror=alert(1)>');
    assert.equal(f.document.querySelector('#album-title img'), null, 'untrusted album title is text, not markup');
    assert.equal(f.document.getElementById('album-cover').hidden, false);
    assert.match(f.document.querySelector('#tracks button').textContent, /<script>bad/);
    assert.equal(f.document.querySelector('#tracks script'), null);
    assert.deepEqual(f.calls.slice(0, 3).map(call => call.url), ['/api/v2/auth/login', '/api/v2/auth/logout', `/api/v2/shared-albums/${albumId}`]);
    assert.equal(f.calls[2].options.headers.authorization, 'Bearer access-secret');
    assert.equal(f.window.localStorage.length, 0); assert.equal(f.window.sessionStorage.length, 0);
    f.document.querySelector('#tracks button').click(); await tick(); await tick();
    assert.equal(f.calls.at(-1).url, `/api/v2/shared-albums/${albumId}/tracks/${trackId}/media?transport=proxy`);
    assert.match(f.document.getElementById('audio').src, /ticket=secret/);
    f.document.getElementById('logout').click();
    assert.equal(f.document.getElementById('login-panel').hidden, false);
    assert.equal(f.document.getElementById('audio').hasAttribute('src'), false);
    assert.equal(f.document.querySelector('#tracks button'), null);
  } finally { f.close(); }
});

test('failed refresh-token revocation never opens a client session', async () => {
  const f = fixture({ logoutFails: true });
  try {
    await login(f);
    assert.equal(f.document.getElementById('login-panel').hidden, false);
    assert.equal(f.document.getElementById('album-panel').hidden, true);
    assert.equal(f.calls.length, 2);
    assert.equal(f.document.getElementById('login-form').elements.password.value, '');
    assert.equal(f.window.localStorage.length, 0);
  } finally { f.close(); }
});


test('login refuses insecure remote HTTP even when submit is triggered directly', async () => {
  const f = fixture({ origin: 'http://remote.example.test' });
  try {
    assert.equal(f.document.getElementById('login-button').disabled, true);
    await login(f);
    assert.equal(f.calls.length, 0);
    assert.match(f.document.getElementById('status').textContent, /HTTPS/);
  } finally { f.close(); }
});


test('owner retries a failed file without re-uploading completed tracks and grants a named listener', async () => {
  const f = fixture({ uploader: true, uploadFailsOnce: true });
  try {
    await login(f);
    const form = f.document.getElementById('upload-form');
    form.elements.title.value = 'Album'; form.elements.artist.value = 'Artist';
    form.elements.recipient.value = 'listener@example.test'; form.elements.privateAlbum.checked = true; form.elements.rights.checked = true;
    Object.defineProperty(form.elements.files, 'files', { value: [new f.window.File(['one'], 'one.mp3', { type: 'audio/mpeg' }), new f.window.File(['two'], 'two.mp3', { type: 'audio/mpeg' })] });
    Object.defineProperty(form.elements.cover, 'files', { value: [new f.window.File(['fake'], 'cover.png', { type: 'image/png' })] });
    form.dispatchEvent(new f.window.Event('submit', { bubbles: true, cancelable: true }));
    await tick(); await tick(); await tick();
    assert.match(f.document.getElementById('status').textContent, /Не удалось передать файл/);
    assert.equal(f.calls.filter(call => call.url === '/api/v2/uploads/upload-one/content').length, 1);
    assert.equal(f.calls.filter(call => call.url === '/api/v2/album-drafts').length, 0);
    form.dispatchEvent(new f.window.Event('submit', { bubbles: true, cancelable: true }));
    await tick(); await tick(); await tick();
    assert.equal(f.calls.filter(call => call.url === '/api/v2/uploads/upload-one/content').length, 1);
    assert.equal(f.calls.filter(call => call.url === '/api/v2/uploads/upload-two/content').length, 2);
    const intents = f.calls.filter(call => call.url === '/api/v2/uploads' && JSON.parse(call.options.body).title === 'two');
    assert.equal(intents.length, 2);
    assert.equal(intents[0].options.headers['Idempotency-Key'], intents[1].options.headers['Idempotency-Key']);
    assert.equal(f.calls.find(call => call.url === `/api/v2/album-drafts/${albumId}/cover`).options.method, 'PUT');
    const grant = f.calls.find(call => call.url === `/api/v2/album-drafts/${albumId}/access`);
    assert.deepEqual(JSON.parse(grant.options.body), { recipientEmail: 'listener@example.test', rightsConfirmed: true, durationDays: 30 });
    assert.equal(f.document.getElementById('share-result').hidden, false);
    assert.equal(f.document.getElementById('share-link').value, `https://private.test/family?album=${albumId}`);
    assert.equal(f.calls.find(call => call.url === '/api/v2/uploads/upload-one/content').options.headers.authorization, 'Bearer access-secret');
    f.document.getElementById('revoke-link').click(); await tick();
    assert.equal(f.calls.at(-1).options.method, 'DELETE');
    assert.deepEqual(JSON.parse(f.calls.at(-1).options.body), { recipientEmail: 'listener@example.test' });
    assert.equal(f.document.getElementById('share-result').hidden, true);
  } finally { f.close(); }
});


test('users create their own account explicitly and are asked to sign in', async () => {
  const f = fixture();
  try {
    assert.equal(f.calls.length, 0, 'loading the page never creates an account');
    const form = f.document.getElementById('register-form');
    form.elements.invitationCode.value = 'my-private-invitation-code'; form.elements.displayName.value = 'New user'; form.elements.email.value = 'new@example.test'; form.elements.password.value = 'a long private password';
    form.dispatchEvent(new f.window.Event('submit', { bubbles: true, cancelable: true }));
    await tick(); await tick();
    assert.deepEqual(f.calls.map(c => c.url), ['/api/v2/auth/register-invited', '/api/v2/auth/logout']);
    assert.deepEqual(JSON.parse(f.calls[0].options.body), { email: 'new@example.test', password: 'a long private password', displayName: 'New user', invitationCode: 'my-private-invitation-code' });
    assert.equal(JSON.parse(f.calls[1].options.body).refreshToken, 'registered-refresh');
    assert.equal(form.elements.password.value, '');
    assert.equal(f.document.getElementById('login-form').elements.email.value, 'new@example.test');
    assert.equal(f.document.getElementById('album-panel').hidden, true);
    assert.equal(f.window.localStorage.length, 0);
  } finally { f.close(); }
});

test('closed registration and insecure origins fail without creating accounts', async () => {
  for (const options of [{ registrationDisabled: true }, { origin: 'http://remote.example.test' }]) {
    const f = fixture(options);
    try {
      const form = f.document.getElementById('register-form');
      form.elements.email.value = 'new@example.test'; form.elements.displayName.value = 'New'; form.elements.password.value = 'very long password';
      form.dispatchEvent(new f.window.Event('submit', { bubbles: true, cancelable: true }));
      await tick(); await tick();
      assert.match(f.document.getElementById('status').textContent, options.registrationDisabled ? /закрыта/ : /HTTPS/);
      if (options.origin) assert.equal(f.calls.length, 0);
      else assert.equal(form.elements.password.value, '');
    } finally { f.close(); }
  }
});

test('upload respects a server rate limit and retries the same intent safely', async () => {
  const f = fixture({ uploader: true, rateLimitOnce: true });
  try {
    f.window.setTimeout = callback => { queueMicrotask(callback); return 1; };
    await login(f);
    const form = f.document.getElementById('upload-form');
    form.elements.title.value = 'Album'; form.elements.artist.value = 'Artist'; form.elements.recipient.value = 'listener@example.test'; form.elements.privateAlbum.checked = true; form.elements.rights.checked = true;
    Object.defineProperty(form.elements.files, 'files', { value: [new f.window.File(['one'], 'one.mp3', { type: 'audio/mpeg' })] });
    Object.defineProperty(form.elements.cover, 'files', { value: [new f.window.File(['fake'], 'cover.png', { type: 'image/png' })] });
    form.dispatchEvent(new f.window.Event('submit', { bubbles: true, cancelable: true }));
    await tick(); await tick(); await tick();
    const intents = f.calls.filter(c => c.url === '/api/v2/uploads');
    assert.equal(intents.length, 2);
    assert.equal(intents[0].options.headers['Idempotency-Key'], intents[1].options.headers['Idempotency-Key']);
    assert.equal(f.document.getElementById('share-result').hidden, false);
  } finally { f.close(); }
});


test('owner can recover an album, grant and revoke access after signing in again', async () => {
  const f = fixture({ uploader: true });
  try {
    await login(f);
    f.document.getElementById('refresh-drafts').click(); await tick(); await tick();
    const form = f.document.getElementById('draft-access-form');
    assert.equal(form.elements.albumId.options.length, 2);
    assert.equal(form.elements.albumId.options[1].textContent, '<unsafe> — Artist · приватный');
    assert.equal(form.querySelector('unsafe'), null);
    assert.equal(f.document.getElementById('more-drafts').hidden, false);
    f.document.getElementById('more-drafts').click(); await tick(); await tick();
    assert.equal(form.elements.albumId.options.length, 3);
    assert.equal(f.document.getElementById('more-drafts').hidden, true);
    form.elements.albumId.value = albumId; form.elements.recipient.value = 'listener@example.test'; form.elements.rights.checked = true;
    form.dispatchEvent(new f.window.Event('submit', { bubbles: true, cancelable: true }));
    await tick(); await tick();
    assert.equal(f.document.getElementById('draft-share-link').value, `https://private.test/family?album=${albumId}`);
    f.document.getElementById('revoke-draft').click(); await tick(); await tick();
    assert.equal(f.calls.at(-1).options.method, 'DELETE');
    assert.equal(f.document.getElementById('draft-share-result').hidden, true);
    f.document.getElementById('logout').click();
    assert.equal(form.elements.albumId.options.length, 1);
    assert.equal(form.elements.recipient.value, '');
  } finally { f.close(); }
});

test('Pages client sends credentials only to the pinned backend and keeps invitation links on the site', async () => {
  const dom = new JSDOM(html, { url: `https://visiontripin.github.io/Vision/?album=${albumId}&server=https://evil.example`, runScripts: 'outside-only' });
  try {
    const win = dom.window;
    const calls = [];
    win.HTMLMediaElement.prototype.pause = function () {};
    win.HTMLMediaElement.prototype.load = function () {};
    win.HTMLMediaElement.prototype.play = async function () {};
    win.fetch = async (url, options = {}) => {
      const target = new URL(url, win.location.href); calls.push({ target, options });
      assert.equal(target.origin, 'https://family.example.test');
      assert.equal(options.redirect, 'error');
      let data;
      if (target.pathname.endsWith('/login')) data = { accessToken: 'fixture-access', refreshToken: 'fixture-refresh', user: { id: accountId, displayName: 'Listener', role: 'listener' } };
      else if (target.pathname.endsWith('/logout')) data = { ok: true };
      else if (target.pathname === '/api/v2/shared-albums') data = { items: [], nextCursor: null };
      else if (target.pathname.endsWith('/cover')) return { ok: false, status: 404 };
      else if (target.pathname.endsWith('/media')) data = { url: `/api/v2/shared-albums/${albumId}/tracks/${trackId}/stream?ticket=fixture` };
      else data = { id: albumId, title: 'Album', artistDisplay: 'Artist', tracks: [{ id: trackId, position: 1, title: 'Track' }] };
      return { ok: true, status: 200, json: async () => data };
    };
    win.eval(script.replace('const backendOrigin = location.origin;', 'const backendOrigin = "https://family.example.test";'));
    const form = win.document.getElementById('login-form');
    form.elements.email.value = 'test@example.test'; form.elements.password.value = 'synthetic password';
    form.dispatchEvent(new win.Event('submit', { bubbles: true, cancelable: true }));
    await tick(); await tick();
    assert.equal(win.document.getElementById('album-title').textContent, 'Album');
    win.document.querySelector('#tracks button').click(); await tick(); await tick();
    assert.equal(new URL(win.document.getElementById('audio').src).origin, 'https://family.example.test');
    assert.ok(calls.every(call => call.target.origin !== 'https://evil.example'));
    assert.equal(win.localStorage.length, 0);
  } finally { dom.window.close(); }
});


test('Pages album upload sends audio, cover and bearer credentials to pinned backend only', async () => {
  const f = fixture({ uploader: true, remoteBackend: true, origin: 'https://visiontripin.github.io' });
  try {
    await login(f);
    const form = f.document.getElementById('upload-form');
    form.elements.title.value = 'Album'; form.elements.artist.value = 'Artist'; form.elements.recipient.value = 'listener@example.test'; form.elements.privateAlbum.checked = true; form.elements.rights.checked = true;
    Object.defineProperty(form.elements.files, 'files', { value: [new f.window.File(['one'], 'one.mp3', { type: 'audio/mpeg' })] });
    Object.defineProperty(form.elements.cover, 'files', { value: [new f.window.File(['fake'], 'cover.png', { type: 'image/png' })] });
    form.dispatchEvent(new f.window.Event('submit', { bubbles: true, cancelable: true }));
    await tick(); await tick(); await tick();
    assert.equal(f.document.getElementById('share-result').hidden, false);
    const cover = f.calls.find(c => c.url === `/api/v2/album-drafts/${albumId}/cover`);
    assert.equal(cover.rawUrl, `https://family.example.test/api/v2/album-drafts/${albumId}/cover`);
    assert.equal(cover.options.redirect, 'error');
    assert.equal(cover.options.headers.authorization, 'Bearer access-secret');
    assert.ok(f.calls.every(c => c.rawUrl.startsWith('https://family.example.test/')));
    assert.equal(f.document.getElementById('share-link').value, `https://visiontripin.github.io/family?album=${albumId}`);
  } finally { f.close(); }
});

test('listener opens root and sees shared albums after login without an invitation URL', async () => {
  const f = fixture();
  try {
    f.window.history.replaceState(null, '', '/family');
    await login(f);
    const buttons = f.document.querySelectorAll('#shared-albums button');
    assert.equal(buttons.length, 1);
    assert.equal(buttons[0].querySelector('.tile-title').textContent, '<shared>');
    assert.equal(buttons[0].querySelector('.tile-artist').textContent, 'Artist');
    assert.equal(buttons[0].getAttribute('aria-label'), 'Открыть альбом <shared> — Artist');
    assert.equal(f.document.querySelector('#shared-albums shared'), null);
    buttons[0].click(); await tick(); await tick();
    assert.equal(f.document.getElementById('album-title').textContent, '<img src=x onerror=alert(1)>');
    f.document.getElementById('logout').click();
    assert.equal(f.document.querySelectorAll('#shared-albums button').length, 0);
  } finally { f.close(); }
});


test('album advances in order using a fresh authorized media ticket and stops at the end', async () => {
  const f = fixture({ twoTracks: true });
  try {
    await login(f);
    f.document.querySelector('#tracks button').click(); await tick(); await tick();
    f.document.getElementById('audio').dispatchEvent(new f.window.Event('ended')); await tick(); await tick();
    assert.equal(f.calls.at(-1).url, `/api/v2/shared-albums/${albumId}/tracks/${accountId}/media?transport=proxy`);
    assert.equal(f.calls.at(-1).options.headers.authorization, 'Bearer access-secret');
    assert.equal(f.document.getElementById('now-playing').textContent, 'Second');
    const calls = f.calls.length;
    f.document.getElementById('audio').dispatchEvent(new f.window.Event('ended')); await tick();
    assert.equal(f.calls.length, calls);
    assert.match(f.document.getElementById('status').textContent, /Альбом закончился/);
    f.document.getElementById('logout').click();
    f.document.getElementById('audio').dispatchEvent(new f.window.Event('ended')); await tick();
    assert.equal(f.calls.length, calls);
  } finally { f.close(); }
});

test('automatic next track stops when album access is revoked', async () => {
  const f = fixture({ twoTracks: true, denyNext: true });
  try {
    await login(f);
    f.document.querySelector('#tracks button').click(); await tick(); await tick();
    f.document.getElementById('audio').dispatchEvent(new f.window.Event('ended')); await tick(); await tick();
    assert.match(f.document.getElementById('status').textContent, /Альбом недоступен/);
    assert.doesNotMatch(f.document.getElementById('audio').src, /next-secret/);
    const calls = f.calls.length;
    f.document.getElementById('audio').dispatchEvent(new f.window.Event('ended')); await tick();
    assert.equal(f.calls.length, calls);
  } finally { f.close(); }
});


test('family interface uses email instead of exposing account and album identifiers', async () => {
  const f = fixture();
  try {
    await login(f);
    assert.equal(f.document.getElementById('album-form').hidden, true);
    assert.equal(f.document.querySelector('.account-id').hidden, true);
    assert.equal(f.document.querySelector('#upload-form [name=recipient]').type, 'email');
    assert.equal(f.document.querySelector('#draft-access-form [name=recipient]').type, 'email');
    f.document.getElementById('nav-upload').click();
    assert.equal(f.document.getElementById('upload-panel').open, true);
  } finally { f.close(); }
});

test('collection search filters loaded grants and clears on sign out', async () => {
  const f = fixture();
  try {
    await login(f); await tick();
    const search = f.document.getElementById('album-search');
    const item = f.document.querySelector('#shared-albums li');
    assert.ok(item);
    search.value = 'not present'; search.dispatchEvent(new f.window.Event('input'));
    assert.equal(item.hidden, true);
    assert.equal(f.document.getElementById('search-empty').hidden, false);
    search.value = 'artist'; search.dispatchEvent(new f.window.Event('input'));
    assert.equal(item.hidden, false);
    assert.equal(f.document.getElementById('search-empty').hidden, true);
    f.document.getElementById('logout').click();
    assert.equal(search.value, '');
    assert.equal(f.document.querySelector('#shared-albums li'), null);
  } finally { f.close(); }
});

test('collection covers use authorized requests and are removed on logout', async () => {
  const f = fixture();
  try {
    await login(f); await tick(); await tick();
    const card = f.document.querySelector('#shared-albums .track');
    assert.ok(card.querySelector('img.tile-cover'));
    const calls = f.calls.filter(c => c.url === `/api/v2/shared-albums/${albumId}/cover`);
    assert.ok(calls.length >= 1);
    assert.equal(calls.at(-1).options.headers.authorization, 'Bearer access-secret');
    assert.equal(calls.at(-1).options.credentials, 'omit');
    f.document.getElementById('logout').click();
    assert.equal(f.document.querySelector('#shared-albums img'), null);
  } finally { f.close(); }
});

test('local owner may upload privately before a listener registers and start another album', async () => {
  const f = fixture({ uploader: true });
  try {
    await login(f);
    const form = f.document.getElementById('upload-form');
    form.elements.title.value = 'Private'; form.elements.artist.value = 'Artist'; form.elements.privateAlbum.checked = true; form.elements.rights.checked = true;
    Object.defineProperty(form.elements.files, 'files', { configurable: true, value: [new f.window.File(['one'], 'one.mp3', { type: 'audio/mpeg' })] });
    Object.defineProperty(form.elements.cover, 'files', { configurable: true, value: [new f.window.File(['fake'], 'cover.png', { type: 'image/png' })] });
    form.dispatchEvent(new f.window.Event('submit', { bubbles: true, cancelable: true }));
    await tick(); await tick(); await tick();
    assert.ok(f.calls.some(c => c.url === `/api/v2/album-drafts/${albumId}/cover`));
    assert.ok(!f.calls.some(c => c.url === `/api/v2/album-drafts/${albumId}/access`));
    assert.equal(f.document.getElementById('share-result').hidden, true);
    assert.match(f.document.getElementById('status').textContent, /Доступ слушателю можно предоставить позже/);
    f.document.getElementById('new-upload').click();
    assert.equal(form.elements.title.value, '');
    assert.equal(f.document.getElementById('upload-button').hidden, false);
    assert.equal(f.document.getElementById('new-upload').hidden, true);
  } finally { f.close(); }
});

test('album player skips with fresh tickets, marks active track and stops on denied next track', async () => {
  const f = fixture({ twoTracks: true, denyNext: true });
  try {
    await login(f);
    const play = f.document.getElementById('play-album');
    play.click(); await tick(); await tick();
    assert.equal(f.document.querySelector('#tracks button').getAttribute('aria-current'), 'true');
    assert.equal(f.document.getElementById('previous-track').disabled, true);
    assert.equal(f.document.getElementById('next-track').disabled, false);
    f.document.getElementById('next-track').click(); await tick(); await tick();
    assert.match(f.document.getElementById('status').textContent, /Альбом недоступен/);
    assert.equal(f.document.getElementById('audio').hasAttribute('src'), false);
    assert.equal(f.document.getElementById('next-track').disabled, true);
  } finally { f.close(); }
});

test('album player goes forward and backward with fresh track tickets', async () => {
  const f = fixture({ twoTracks: true });
  try {
    await login(f); f.document.getElementById('play-album').click(); await tick(); await tick();
    f.document.getElementById('next-track').click(); await tick(); await tick();
    assert.equal(f.document.getElementById('now-playing').textContent, 'Second');
    assert.equal(f.document.getElementById('next-track').disabled, true);
    assert.equal(f.document.getElementById('previous-track').disabled, false);
    f.document.getElementById('previous-track').click(); await tick(); await tick();
    assert.equal(f.document.getElementById('now-playing').textContent, '<script>bad()</script>');
    assert.equal(f.calls.filter(c => c.url === `/api/v2/shared-albums/${albumId}/tracks/${trackId}/media?transport=proxy`).length, 2);
  } finally { f.close(); }
});


test('default album publication explicitly opens to registered users only after cover upload', async () => {
  const f = fixture({ uploader: true });
  try {
    await login(f);
    const form = f.document.getElementById('upload-form');
    assert.equal(form.elements.privateAlbum.checked, false);
    form.elements.title.value = 'Open'; form.elements.artist.value = 'Artist'; form.elements.rights.checked = true;
    Object.defineProperty(form.elements.files, 'files', { value: [new f.window.File(['one'], 'one.mp3')] });
    Object.defineProperty(form.elements.cover, 'files', { value: [new f.window.File(['fake'], 'cover.png', { type: 'image/png' })] });
    form.dispatchEvent(new f.window.Event('submit', { bubbles: true, cancelable: true }));
    await tick(); await tick(); await tick();
    const cover = f.calls.findIndex(c => c.url === `/api/v2/album-drafts/${albumId}/cover`);
    const audience = f.calls.findIndex(c => c.url === `/api/v2/album-drafts/${albumId}/audience`);
    assert.ok(cover >= 0 && audience > cover);
    assert.deepEqual(JSON.parse(f.calls[audience].options.body), { audience: 'registered', rightsConfirmed: true });
    assert.match(f.document.getElementById('status').textContent, /открыт для зарегистрированных/);
    assert.ok(!f.calls.some(c => c.url === `/api/v2/album-drafts/${albumId}/access`));
  } finally { f.close(); }
});


test('open registration requires no invitation and retains no session', async () => {
  const f = fixture();
  try {
    const form = f.document.getElementById('register-form');
    form.elements.displayName.value = 'Open listener'; form.elements.email.value = 'open@example.test'; form.elements.password.value = 'long enough password';
    form.dispatchEvent(new f.window.Event('submit', { bubbles: true, cancelable: true }));
    await tick(); await tick();
    assert.deepEqual(f.calls.map(c => c.url), ['/api/v2/auth/register', '/api/v2/auth/logout']);
    assert.equal(Object.hasOwn(JSON.parse(f.calls[0].options.body), 'invitationCode'), false);
    assert.equal(f.document.getElementById('album-panel').hidden, true);
  } finally { f.close(); }
});
