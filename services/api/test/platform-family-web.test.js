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

function fixture({ logoutFails = false, origin = 'https://private.test' } = {}) {
  const dom = new JSDOM(html, { url: `${origin}/family?album=${albumId}`, runScripts: 'outside-only' });
  const { window } = dom;
  const calls = [];
  window.HTMLMediaElement.prototype.pause = function () {};
  window.HTMLMediaElement.prototype.load = function () {};
  window.HTMLMediaElement.prototype.play = async function () {};
  window.fetch = async (url, options) => {
    calls.push({ url, options });
    let data;
    if (url === '/api/v2/auth/login') data = { accessToken: 'access-secret', refreshToken: 'refresh-secret', user: { id: accountId, displayName: '<b>Listener</b>' } };
    else if (url === '/api/v2/auth/logout') {
      if (logoutFails) return { ok: false, status: 503 };
      data = { ok: true };
    } else if (url === `/api/v2/shared-albums/${albumId}`) data = { id: albumId, title: '<img src=x onerror=alert(1)>', artistDisplay: 'Artist', tracks: [{ id: trackId, position: 1, title: '<script>bad()</script>' }] };
    else if (url === `/api/v2/shared-albums/${albumId}/tracks/${trackId}/media`) data = { url: 'https://private-storage.test/file?signature=secret' };
    else throw new Error(`unexpected URL ${url}`);
    return { ok: true, status: 200, json: async () => data };
  };
  window.eval(script);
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
    assert.match(f.document.querySelector('#tracks button').textContent, /<script>bad/);
    assert.equal(f.document.querySelector('#tracks script'), null);
    assert.deepEqual(f.calls.slice(0, 3).map(call => call.url), ['/api/v2/auth/login', '/api/v2/auth/logout', `/api/v2/shared-albums/${albumId}`]);
    assert.equal(f.calls[2].options.headers.authorization, 'Bearer access-secret');
    assert.equal(f.window.localStorage.length, 0); assert.equal(f.window.sessionStorage.length, 0);
    f.document.querySelector('#tracks button').click(); await tick(); await tick();
    assert.equal(f.calls.at(-1).url, `/api/v2/shared-albums/${albumId}/tracks/${trackId}/media`);
    assert.match(f.document.getElementById('audio').src, /signature=secret/);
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
