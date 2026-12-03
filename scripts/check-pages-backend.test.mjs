import { test } from 'node:test';
import assert from 'node:assert/strict';
import { checkPagesBackend, classifyPreflightFailure } from './check-pages-backend.mjs';

const config = { apiOrigin: 'https://family.example.test' };
const goodHeaders = { 'access-control-allow-origin': 'https://visiontripin.github.io', 'access-control-allow-methods': 'POST', 'access-control-allow-headers': 'Authorization, Content-Type' };
const reply = (status = 204, headers = goodHeaders) => ({ status, headers: new Headers(headers) });

test('disabled Pages backend requires no network request', async () => {
  assert.equal(await checkPagesBackend({ apiOrigin: null }, { fetchImpl: () => { throw new Error('unexpected request'); } }), false);
});

test('family Pages checks exact pinned TLS origin and preflight without credentials or redirects', async () => {
  let seen;
  const checked = await checkPagesBackend(config, { fetchImpl: async (url, options) => { seen = { url, options }; return reply(); } });
  assert.equal(checked, true);
  assert.equal(seen.url, 'https://family.example.test/api/v2/auth/login');
  assert.equal(seen.options.method, 'OPTIONS');
  assert.equal(seen.options.redirect, 'error');
  assert.equal(seen.options.credentials, 'omit');
  assert.equal(seen.options.headers.Origin, 'https://visiontripin.github.io');
});

test('backend errors, redirects and incorrect CORS prevent publication', async () => {
  const cases = [
    () => { throw new Error('network or certificate error'); },
    () => reply(302),
    () => reply(200),
    () => reply(204, { ...goodHeaders, 'access-control-allow-origin': '*' }),
    () => reply(204, { ...goodHeaders, 'access-control-allow-methods': 'GET' }),
    () => reply(204, { ...goodHeaders, 'access-control-allow-headers': 'authorization' }),
    () => reply(204, { ...goodHeaders, 'access-control-allow-credentials': 'true' }),
  ];
  for (const fetchImpl of cases) await assert.rejects(checkPagesBackend(config, { fetchImpl }), /Keep the existing Pages site/);
  await assert.rejects(checkPagesBackend({ apiOrigin: 'http://localhost' }, { fetchImpl: () => reply() }));
});


test('preflight diagnostics classify errors without disclosing raw error text', async () => {
  for (const [error, expected] of [
    [Object.assign(new Error('secret'), { cause: { code: 'ENOTFOUND' } }), 'dns'],
    [Object.assign(new Error('secret'), { cause: { code: 'ECONNREFUSED' } }), 'connection'],
    [Object.assign(new Error('secret'), { cause: { code: 'CERT_HAS_EXPIRED' } }), 'certificate'],
    [Object.assign(new Error('secret'), { name: 'TimeoutError' }), 'timeout'],
    [Object.assign(new Error('secret'), { cause: { code: 'secret' } }), 'other'],
  ]) {
    assert.equal(classifyPreflightFailure(error), expected);
    await assert.rejects(checkPagesBackend(config, { fetchImpl: () => { throw error; } }), e => e.message.includes(`(${expected})`) && !e.message.includes('secret'));
  }
});
