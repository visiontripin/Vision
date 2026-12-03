// @ts-check
// Restricted listener gateway by default. Creator routes require explicit opt-in;
// untrusted media is still processed and has not been independently sandboxed.
import { createServer, request as httpRequest } from 'node:http';

const ID = '[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}';
const route = (pattern, methods, maxBody = 0) => ({ pattern: new RegExp(`^${pattern}$`, 'i'), methods, maxBody });
const routes = [
  route('/api/v2/auth/(?:register-invited|login|logout)', ['POST'], 16384),
  route('/api/v2/shared-albums', ['GET']),
  route(`/api/v2/shared-albums/${ID}`, ['GET']),
  route(`/api/v2/shared-albums/${ID}/cover`, ['GET']),
  route(`/api/v2/shared-albums/${ID}/tracks/${ID}/(?:media|stream)`, ['GET']),
];
// The owner must explicitly enable creator mode; otherwise this boundary stays listener-only.
const creatorRoutes = [
  route('/api/v2/auth/register', ['POST'], 16384),
  route('/api/v2/me/artist', ['POST'], 16384),
  route('/api/v2/uploads', ['POST'], 16384),
  route(`/api/v2/uploads/${ID}/content`, ['PUT'], 200 * 1024 * 1024),
  route(`/api/v2/uploads/${ID}/complete`, ['POST'], 16384),
  route('/api/v2/album-drafts', ['GET', 'POST'], 16384),
  route(`/api/v2/album-drafts/${ID}`, ['GET', 'DELETE']),
  route(`/api/v2/album-drafts/${ID}/cover`, ['GET', 'PUT'], 8 * 1024 * 1024),
  route(`/api/v2/album-drafts/${ID}/audience`, ['POST'], 16384),
  route(`/api/v2/album-drafts/${ID}/access`, ['POST', 'DELETE'], 16384),
  route(`/api/v2/album-drafts/${ID}/access/${ID}`, ['DELETE']),
];
const ALLOWED_REQUEST_HEADERS = new Set(['origin', 'authorization', 'content-type', 'content-length', 'idempotency-key', 'range', 'access-control-request-method', 'access-control-request-headers']);
const BLOCKED_RESPONSE_HEADERS = new Set(['set-cookie', 'location', 'connection', 'transfer-encoding']);
const PAGE_ORIGIN = 'https://visiontripin.github.io';

/** @param {{host?:string, port?:number, maxConcurrent?:number, publicCreators?:boolean}} [options] */
export function createFamilyPublicGateway({ host = 'api', port = 4400, maxConcurrent = 8, publicCreators = false } = {}) {
  let active = 0;
  const server = createServer((req, res) => {
    const fail = (status) => { res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' }); res.end('{"error":"unavailable"}'); };
    if (active >= maxConcurrent) { fail(503); return; }
    let url;
    try { url = new URL(req.url || '/', 'http://gateway.invalid'); } catch { fail(400); return; }
    // Do not authorize a normalized path while forwarding a different raw
    // target upstream (dot segments, backslashes, absolute form or fragments).
    if (typeof req.url !== 'string' || req.url !== url.pathname + url.search || !req.url.startsWith('/') || req.url.startsWith('//')) { fail(400); return; }
    const path = url.pathname;
    const match = (publicCreators ? [...routes, ...creatorRoutes] : routes).find(item => item.pattern.test(path));
    if (!match || path.includes('%')) { fail(404); return; }
    const method = req.method || '';
    if (method !== 'OPTIONS' && !match.methods.includes(method)) { fail(405); return; }
    if (req.headers.origin && req.headers.origin !== PAGE_ORIGIN) { fail(403); return; }
    if (typeof req.url !== 'string' || req.url.length > 4096) { fail(414); return; }
    const length = req.headers['content-length'];
    if (['POST', 'PUT'].includes(method) || (method === 'DELETE' && match.maxBody > 0)) {
      if (typeof length !== 'string' || !/^\d+$/.test(length) || !Number.isSafeInteger(Number(length)) || Number(length) > match.maxBody) { fail(413); return; }
    } else if ((length && length !== '0') || req.headers['transfer-encoding']) { fail(400); return; }
    /** @type {import('node:http').OutgoingHttpHeaders} */
    const headers = {};
    for (const [key, value] of Object.entries(req.headers)) if (ALLOWED_REQUEST_HEADERS.has(key) && value !== undefined) headers[key] = value;
    active++;
    let settled = false;
    const finish = () => { if (!settled) { settled = true; active--; } };
    const upstream = httpRequest({ host, port, method, path: req.url, headers }, response => {
      if ((response.statusCode || 500) >= 300 && (response.statusCode || 500) < 400) { response.resume(); fail(502); return; }
      const safeHeaders = Object.fromEntries(Object.entries(response.headers).filter(([key]) => !BLOCKED_RESPONSE_HEADERS.has(key)));
      res.writeHead(response.statusCode || 502, safeHeaders);
      response.on('error', () => res.destroy());
      response.pipe(res);
    });
    upstream.on('error', () => { if (!res.headersSent) fail(502); else res.destroy(); });
    req.on('aborted', () => upstream.destroy());
    res.on('close', () => { finish(); if (!upstream.destroyed) upstream.destroy(); });
    res.on('finish', finish);
    req.pipe(upstream);
  });
  server.headersTimeout = 15_000;
  server.requestTimeout = 10 * 60_000;
  server.keepAliveTimeout = 5_000;
  return server;
}
