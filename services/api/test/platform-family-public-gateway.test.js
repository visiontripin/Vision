import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer, request } from 'node:http';
import { createFamilyPublicGateway } from '../src/platform/family-public-gateway.js';

const id = 'abcdefab-1234-4234-8234-abcdefabcdef';
const listen = async server => { await new Promise(resolve => server.listen(0, '127.0.0.1', resolve)); return server.address().port; };
const close = server => new Promise(resolve => server.close(resolve));
test('experimental public gateway permits only scoped family routes and strips untrusted proxy headers', async () => {
  const seen = [];
  const upstream = createServer((req, res) => {
    seen.push({ url: req.url, headers: req.headers, method: req.method });
    res.setHeader('Set-Cookie', 'sensitive=fixture');
    res.setHeader('Access-Control-Allow-Origin', 'https://visiontripin.github.io');
    res.setHeader('Content-Type', 'application/json');
    res.end('{"ok":true}');
  });
  const port = await listen(upstream);
  const gateway = createFamilyPublicGateway({ host: '127.0.0.1', port });
  const target = `http://127.0.0.1:${await listen(gateway)}`;
  try {
    const response = await fetch(`${target}/api/v2/auth/login`, { method: 'POST', headers: { origin: 'https://visiontripin.github.io', 'content-type': 'application/json', 'x-forwarded-for': '1.2.3.4', cookie: 'bad=1' }, body: '{}' });
    assert.equal(response.status, 200);
    assert.equal(response.headers.get('set-cookie'), null);
    assert.equal(response.headers.get('access-control-allow-origin'), 'https://visiontripin.github.io');
    assert.equal(seen[0].headers['x-forwarded-for'], undefined);
    assert.equal(seen[0].headers.cookie, undefined);
    assert.equal(seen[0].headers.origin, 'https://visiontripin.github.io');
    for (const path of ['/metrics', '/api/v2/auth/register', '/api/v2/claims', '/api/v2/admin/claims', '/api/v2/catalog', '/family', '/api/v2/%6de', '/api/v2/uploads/not-a-uuid/content']) assert.equal((await fetch(target + path)).status, 404, path);
    assert.equal((await fetch(target + '/api/v2/auth/login', { method: 'PUT' })).status, 405);
    assert.equal((await fetch(target + '/api/v2/auth/login', { method: 'POST', headers: { origin: 'https://evil.example' }, body: '{}' })).status, 403);
    assert.equal((await fetch(target + '/api/v2/auth/login', { method: 'POST', body: 'x'.repeat(16385) })).status, 413);
    for (const path of ['/api/v2/me/artist', '/api/v2/uploads', `/api/v2/uploads/${id}/content`, '/api/v2/album-drafts', `/api/v2/album-drafts/${id}/cover`, `/api/v2/album-drafts/${id}/access`, `/api/v2/album-drafts/${id}/audience`]) assert.equal((await fetch(target + path)).status, 404, `owner route blocked: ${path}`);
    const preflight = await fetch(`${target}/api/v2/shared-albums/${id}/cover`, { method: 'OPTIONS', headers: { origin: 'https://visiontripin.github.io', 'access-control-request-method': 'GET', 'access-control-request-headers': 'authorization' } });
    assert.equal(preflight.status, 200);
    assert.equal(seen.at(-1).method, 'OPTIONS');
  } finally { await close(gateway); await close(upstream); }
});


test('gateway rejects ambiguous raw request targets before forwarding', async () => {
  let forwarded = 0;
  const upstream = createServer((_req, res) => { forwarded++; res.end('ok'); });
  const port = await listen(upstream);
  const gateway = createFamilyPublicGateway({ host: '127.0.0.1', port });
  const gatewayPort = await listen(gateway);
  const raw = path => new Promise((resolve, reject) => {
    const req = request({ host: '127.0.0.1', port: gatewayPort, path, method: 'GET' }, res => { res.resume(); res.on('end', () => resolve(res.statusCode)); });
    req.on('error', reject); req.end();
  });
  try {
    for (const path of ['/api/v2/other/../shared-albums', '/api/v2/%2e%2e/v2/shared-albums', '//gateway.invalid/api/v2/shared-albums', '/api/v2/other\\..\\shared-albums', '/api/v2/shared-albums#fragment']) {
      assert.equal(await raw(path), 400, path);
    }
    assert.equal(forwarded, 0);
    assert.equal(await raw('/api/v2/shared-albums?limit=50&after=abc'), 200);
    assert.equal(forwarded, 1);
  } finally { await close(gateway); await close(upstream); }
});

test('creator gateway is explicitly opt-in and bounds public upload routes', async () => {
  const seen = [];
  const upstream = createServer((req, res) => { seen.push({ url: req.url, method: req.method }); req.resume(); res.end('{}'); });
  const port = await listen(upstream);
  const gateway = createFamilyPublicGateway({ host: '127.0.0.1', port, publicCreators: true });
  const target = `http://127.0.0.1:${await listen(gateway)}`;
  try {
    const opts = { method: 'POST', headers: { origin: 'https://visiontripin.github.io', 'content-type': 'application/json' }, body: '{}' };
    for (const path of ['/api/v2/auth/register', '/api/v2/me/artist', '/api/v2/uploads', '/api/v2/album-drafts', `/api/v2/album-drafts/${id}/audience`]) assert.equal((await fetch(target + path, opts)).status, 200, path);
    assert.equal((await fetch(target + `/api/v2/uploads/${id}/content`, { method: 'PUT', body: 'audio' })).status, 200);
    assert.equal((await fetch(target + `/api/v2/album-drafts/${id}/cover`, { method: 'PUT', body: 'cover' })).status, 200);
    assert.equal((await fetch(target + '/api/v2/auth/register', { ...opts, headers: { origin: 'https://evil.example' } })).status, 403);
    assert.equal((await fetch(target + '/api/v2/uploads', { ...opts, body: 'x'.repeat(16385) })).status, 413);
    assert.equal((await fetch(target + '/api/v2/admin/claims')).status, 404);
    assert.ok(seen.some(entry => entry.url.endsWith('/content')));
  } finally { await close(gateway); await close(upstream); }
});
