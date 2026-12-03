// @ts-check
import { createServer } from 'node:http';
import { DEFAULT_UPLOAD_BUDGET } from './upload-budget.js';
import { pipeline } from 'node:stream/promises';
import { issueFamilyStreamTicket, verifyFamilyStreamTicket } from './family-stream-ticket.js';
import { readFile } from 'node:fs/promises';
import { randomUUID, timingSafeEqual } from 'node:crypto';
import { PlatformHttpMetrics, platformMetricRoute } from './metrics.js';
import { PlatformAuthError, requirePlatformAuthSecret } from './auth-crypto.js';
import { putPrivateAlbumCover, getPrivateAlbumCover, getAccountSharedAlbumCover } from './album-cover-storage.js';
import { grantAlbumAccountAccess, revokeAlbumAccountAccess, revokeAlbumAccessByEmail, getAccountSharedAlbum, listAccountSharedAlbums, createAccountSharedAlbumMediaUrl, getAccountSharedAlbumMediaObject } from './album-account-access.js';
import { createPrivateAlbumDraft, getPrivateAlbumDraft, deletePrivateAlbumDraft, listPrivateAlbumDrafts, setAlbumAudience } from './albums.js';
import { getTrackForActor, listPublicCatalog, updateTrackMetadata } from './catalog.js';
import {
  createRightsClaim,
  decideModeration,
  fileCounterNotice,
  listModerationQueue,
  listRightsClaims,
  requestTrackPublication,
} from './moderation.js';
import {
  createArtistProfile,
  getCurrentUser,
  loginWithPassword,
  registerWithPassword,
  revokeRefreshToken,
  rotateRefreshToken,
  updateCurrentUserProfile,
} from './identity.js';
import { PLATFORM_OPENAPI } from './openapi.js';
import { getPlatformSchemaStatus, PLATFORM_SCHEMA_VERSION } from './migrations.js';
import { completeUploadIntent, createUploadIntent, uploadIntentContent } from './upload.js';
import { createTrackMediaUrl } from './media.js';
import { createPlaybackSession, ingestPlayEvents, revokePlaybackSession } from './events.js';
import { getRecommendations } from './recsys.js';
import { renderRadioScript, UnconfiguredTtsProvider } from './voice.js';
import { getRadioSchedule, recordRadioFeedback, skipRadioSegment, startRadioSession } from './radio.js';
import {
  PLATFORM_RATE_LIMIT_POLICIES,
  PlatformRateLimitUnavailableError,
} from './rate-limit.js';

const MAX_JSON_BYTES = 16 * 1024;
const MAX_EVENT_JSON_BYTES = 256 * 1024;
const MAX_COVER_BYTES = 8 * 1024 * 1024;
const ALBUM_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const PAGES_ORIGIN = 'https://visiontripin.github.io';
const CORS_HEADERS = new Set(['authorization', 'content-type', 'idempotency-key', 'range']);
const FAMILY_ASSETS = new Map([
  ['/family', ['index.html', 'text/html; charset=utf-8']],
  ['/family/app.mjs', ['app.mjs', 'text/javascript; charset=utf-8']],
  ['/family/style.css', ['style.css', 'text/css; charset=utf-8']],
  ['/family/hero.jpg', ['hero.jpg', 'image/jpeg']],
]);
const ROUTE_METHODS = new Map([
  ['/family', ['GET']],
  ['/family/app.mjs', ['GET']],
  ['/family/style.css', ['GET']],
  ['/family/hero.jpg', ['GET']],
  ['/metrics', ['GET']],
  ['/api/v2/health', ['GET']],
  ['/api/v2/openapi.json', ['GET']],
  ['/api/v2/auth/register', ['POST']],
  ['/api/v2/auth/register-invited', ['POST']],
  ['/api/v2/auth/login', ['POST']],
  ['/api/v2/auth/refresh', ['POST']],
  ['/api/v2/auth/logout', ['POST']],
  ['/api/v2/me', ['GET', 'PATCH']],
  ['/api/v2/me/artist', ['POST']],
  ['/api/v2/catalog', ['GET']],
  ['/api/v2/moderation/queue', ['GET']],
  ['/api/v2/claims', ['POST']],
  ['/api/v2/admin/claims', ['GET']],
  ['/api/v2/uploads', ['POST']],
  ['/api/v2/album-drafts', ['GET', 'POST']],
  ['/api/v2/shared-albums', ['GET']],
  ['/api/v2/playback/sessions', ['POST']],
  ['/api/v2/events', ['POST']],
  ['/api/v2/recommendations', ['GET']],
  ['/api/v2/voice/render', ['POST']],
  ['/api/v2/radio/session', ['POST']],
]);

function securityHeaders(res) {
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'no-referrer');
}

function hasMetricsBearer(req, expectedToken) {
  if (!expectedToken) return false;
  const match = /^Bearer ([^\s]+)$/i.exec(String(req.headers.authorization || ''));
  if (!match) return false;
  const actual = Buffer.from(match[1]);
  const expected = Buffer.from(expectedToken);
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}

function requestPathname(req) {
  try {
    return new URL(req.url || '/', 'http://platform.local').pathname;
  } catch {
    return 'unmatched';
  }
}

function sendJson(res, statusCode, body) {
  res.statusCode = statusCode;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.end(JSON.stringify(body));
}

function assertAllowedFields(body, allowed) {
  const unknown = Object.keys(body).find((key) => !allowed.includes(key));
  if (unknown) throw new PlatformAuthError('invalid_input', 400, `Unknown field: ${unknown}.`);
}

/** Do not trust X-Forwarded-For until a trusted-proxy allowlist is designed and enforced. */
function requestAddressSubject(req) {
  const address = req.socket?.remoteAddress;
  return typeof address === 'string' && address.length <= 128 ? address : 'unknown';
}

function rateLimitIdentitySubject(value) {
  if (typeof value !== 'string') return `invalid-${typeof value}`;
  const normalized = value.normalize('NFKC').trim().toLowerCase();
  return normalized.slice(0, 1_024) || 'empty';
}

function requestRateLimitPolicies(method, pathname, matches) {
  if (pathname === '/api/v2/health' || pathname === '/api/v2/openapi.json') return [];
  if (pathname === '/api/v2/auth/register' || pathname === '/api/v2/auth/register-invited') return [PLATFORM_RATE_LIMIT_POLICIES.registerIp];
  if (pathname === '/api/v2/auth/login') return [PLATFORM_RATE_LIMIT_POLICIES.loginIp];
  if (pathname === '/api/v2/auth/refresh' || pathname === '/api/v2/auth/logout') {
    return [PLATFORM_RATE_LIMIT_POLICIES.refreshIp];
  }
  if (pathname === '/api/v2/catalog' || matches.trackMediaMatch || (matches.trackMatch && method === 'GET')) {
    return [PLATFORM_RATE_LIMIT_POLICIES.publicReadIp];
  }
  if (pathname === '/api/v2/uploads' || matches.uploadCompleteMatch || matches.uploadContentMatch) return [PLATFORM_RATE_LIMIT_POLICIES.uploadIp];
  if (pathname === '/api/v2/events') return [PLATFORM_RATE_LIMIT_POLICIES.eventIp];
  if (pathname === '/api/v2/claims') return [PLATFORM_RATE_LIMIT_POLICIES.rightsClaimIp];
  if (pathname === '/api/v2/radio/session') return [PLATFORM_RATE_LIMIT_POLICIES.radioSessionIp];
  if (pathname === '/api/v2/voice/render') return [PLATFORM_RATE_LIMIT_POLICIES.voiceRenderIp];
  if (method === 'GET') return [PLATFORM_RATE_LIMIT_POLICIES.apiReadIp];
  return [PLATFORM_RATE_LIMIT_POLICIES.apiWriteIp];
}

async function enforceRateLimit(rateLimiter, policy, subject, res, requestId) {
  let decision;
  try {
    decision = await rateLimiter.consume({ ...policy, subject });
  } catch (error) {
    if (error instanceof PlatformRateLimitUnavailableError) throw error;
    throw new PlatformRateLimitUnavailableError(error);
  }

  res.setHeader('RateLimit-Limit', String(decision.limit));
  res.setHeader('RateLimit-Remaining', String(decision.remaining));
  res.setHeader('RateLimit-Reset', String(Math.max(0, Math.ceil((decision.resetAtMs - Date.now()) / 1_000))));
  if (decision.allowed) return true;

  const retryAfter = Math.max(1, Math.ceil(decision.retryAfterMs / 1_000));
  res.setHeader('Retry-After', String(retryAfter));
  sendJson(res, 429, {
    error: { code: 'rate_limited', message: 'Too many requests. Try again later.', request_id: requestId },
  });
  return false;
}

/** @param {import('node:http').IncomingMessage} req @param {number} [maxBytes] */
async function readJson(req, maxBytes = MAX_JSON_BYTES) {
  const contentType = String(req.headers['content-type'] || '').split(';', 1)[0].trim().toLowerCase();
  if (contentType !== 'application/json') {
    throw new PlatformAuthError('unsupported_media_type', 415, 'Content-Type must be application/json.');
  }
  const declaredLength = Number(req.headers['content-length'] || 0);
  if (declaredLength > maxBytes) {
    throw new PlatformAuthError('request_too_large', 413, 'JSON request body is too large.');
  }

  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    const bytes = Buffer.from(chunk);
    size += bytes.length;
    if (size > maxBytes) {
      throw new PlatformAuthError('request_too_large', 413, 'JSON request body is too large.');
    }
    chunks.push(bytes);
  }
  try {
    const body = JSON.parse(Buffer.concat(chunks).toString('utf8'));
    if (!body || typeof body !== 'object' || Array.isArray(body)) throw new Error('Expected an object.');
    return body;
  } catch {
    throw new PlatformAuthError('invalid_json', 400, 'Request body must be a JSON object.');
  }
}

/** @param {import('node:http').IncomingMessage} req */
async function readCoverBytes(req) {
  const declared = Number(req.headers['content-length'] || 0);
  if (!Number.isSafeInteger(declared) || declared < 0 || declared > MAX_COVER_BYTES) throw new PlatformAuthError('request_too_large', 413, 'Cover is too large.');
  const chunks = []; let size = 0;
  for await (const chunk of req) {
    const part = Buffer.from(chunk); size += part.length;
    if (size > MAX_COVER_BYTES) throw new PlatformAuthError('request_too_large', 413, 'Cover is too large.');
    chunks.push(part);
  }
  return Buffer.concat(chunks, size);
}

/** @param {import('node:http').IncomingMessage} req */
function bearerToken(req) {
  const header = String(req.headers.authorization || '');
  const match = /^Bearer\s+([^\s]+)$/i.exec(header);
  if (!match) throw new PlatformAuthError('invalid_access_token', 401, 'Access token is required.');
  return match[1];
}

/**
 * Creates the isolated v2 platform API. It is deliberately separate from the
 * legacy SQLite HTTP server until a reviewed cutover is approved.
 * @param {{pool: import('pg').Pool, secret?: string|Buffer, registrationEnabled?: boolean, familyInvitationsEnabled?: boolean, pagesCorsEnabled?: boolean, publicCreators?: boolean,
 *   uploadsEnabled?: boolean, albumDraftsEnabled?: boolean, familyUiEnabled?: boolean, maxUploadBytes?: number, storage?: ReturnType<typeof import('./storage.js').createS3Storage>,
 *   globalUploadBudgetBytes?: number, rateLimiter: Pick<ReturnType<typeof import('./rate-limit.js').createPlatformRateLimiter>, 'consume'> & {ready?: () => Promise<unknown>},
 *   metricsToken?: string, ttsProvider?: import('./voice.js').TtsProvider}} options
 */
export function createPlatformServer({
  pool,
  secret,
  registrationEnabled = false,
  familyInvitationsEnabled = false,
  pagesCorsEnabled = false,
  publicCreators = false,
  uploadsEnabled = false,
  albumDraftsEnabled = false,
  familyUiEnabled = false,
  maxUploadBytes = 200 * 1024 * 1024,
  globalUploadBudgetBytes = DEFAULT_UPLOAD_BUDGET,
  storage,
  rateLimiter,
  metricsToken,
  ttsProvider = new UnconfiguredTtsProvider(),
}) {
  if (!Number.isSafeInteger(globalUploadBudgetBytes) || globalUploadBudgetBytes < 1) throw new Error('Invalid global upload budget.');
  const signingKey = requirePlatformAuthSecret(secret);
  if (!rateLimiter || typeof rateLimiter.consume !== 'function') {
    throw new Error('A platform rate limiter is required before the API can start.');
  }
  if (metricsToken !== undefined && (typeof metricsToken !== 'string' || Buffer.byteLength(metricsToken) < 32
    || metricsToken.includes('\n') || metricsToken.includes('\r'))) {
    throw new Error('PLATFORM_METRICS_TOKEN must be at least 32 bytes and contain no newlines.');
  }

  const metrics = new PlatformHttpMetrics();
  const server = createServer((req, res) => {
    const requestId = randomUUID();
    const startedAt = process.hrtime.bigint();
    res.setHeader('X-Request-Id', requestId);
    securityHeaders(res);
    res.once('finish', () => {
      const method = String(req.method || 'GET').toUpperCase();
      const route = platformMetricRoute(requestPathname(req));
      const durationSeconds = Number(process.hrtime.bigint() - startedAt) / 1_000_000_000;
      metrics.record({ method, route, status: res.statusCode, durationSeconds });
      console.log(JSON.stringify({
        level: res.statusCode >= 500 ? 'error' : 'info',
        event: 'platform_http_request',
        requestId,
        method,
        route,
        status: res.statusCode,
        durationMs: Math.round(durationSeconds * 1_000),
      }));
    });
    void handleRequest(req, res, {
      pool, signingKey, registrationEnabled, familyInvitationsEnabled, pagesCorsEnabled, publicCreators, uploadsEnabled, albumDraftsEnabled, familyUiEnabled, maxUploadBytes, globalUploadBudgetBytes, storage,
      rateLimiter, metricsToken, metrics, ttsProvider, requestId,
    });
  });
  server.requestTimeout = 10 * 60_000;
  server.headersTimeout = 35_000;
  return server;
}

async function handleRequest(req, res, context) {
  const {
    pool, signingKey, registrationEnabled, familyInvitationsEnabled, pagesCorsEnabled, publicCreators, uploadsEnabled, albumDraftsEnabled, familyUiEnabled, maxUploadBytes, globalUploadBudgetBytes, storage,
    rateLimiter, metricsToken, metrics, ttsProvider, requestId,
  } = context;
  const method = String(req.method || 'GET').toUpperCase();
  let url;
  try {
    url = new URL(req.url || '/', 'http://platform.local');
  } catch {
    sendJson(res, 400, { error: { code: 'invalid_url', message: 'Request URL is invalid.', request_id: requestId } });
    return;
  }
  const pathname = url.pathname;
  const albumAudienceMatch = /^\/api\/v2\/album-drafts\/([^/]+)\/audience$/.exec(pathname);
  const albumCoverMatch = /^\/api\/v2\/album-drafts\/([^/]+)\/cover$/.exec(pathname);
  const sharedAlbumCoverMatch = /^\/api\/v2\/shared-albums\/([^/]+)\/cover$/.exec(pathname);
  const albumGrantMatch = /^\/api\/v2\/album-drafts\/([^/]+)\/access$/.exec(pathname);
  const albumRevokeMatch = /^\/api\/v2\/album-drafts\/([^/]+)\/access\/([^/]+)$/.exec(pathname);
  const sharedAlbumStreamMatch = /^\/api\/v2\/shared-albums\/([^/]+)\/tracks\/([^/]+)\/stream$/.exec(pathname);
  const sharedAlbumMediaMatch = /^\/api\/v2\/shared-albums\/([^/]+)\/tracks\/([^/]+)\/media$/.exec(pathname);
  const sharedAlbumMatch = /^\/api\/v2\/shared-albums\/([^/]+)$/.exec(pathname);
  const albumDraftMatch = /^\/api\/v2\/album-drafts\/([^/]+)$/.exec(pathname);
  const trackPublishMatch = /^\/api\/v2\/tracks\/([^/]+)\/publish$/.exec(pathname);
  const trackMediaMatch = /^\/api\/v2\/tracks\/([^/]+)\/media$/.exec(pathname);
  const trackMatch = /^\/api\/v2\/tracks\/([^/]+)$/.exec(pathname);
  const moderationDecisionMatch = /^\/api\/v2\/moderation\/([^/]+)\/decision$/.exec(pathname);
  const claimCounterMatch = /^\/api\/v2\/claims\/([^/]+)\/counter$/.exec(pathname);
  const uploadContentMatch = /^\/api\/v2\/uploads\/([^/]+)\/content$/.exec(pathname);
  const uploadCompleteMatch = /^\/api\/v2\/uploads\/([^/]+)\/complete$/.exec(pathname);
  const radioNextMatch = /^\/api\/v2\/radio\/([^/]+)\/next$/.exec(pathname);
  const radioSkipMatch = /^\/api\/v2\/radio\/([^/]+)\/skip$/.exec(pathname);
  const radioFeedbackMatch = /^\/api\/v2\/radio\/([^/]+)\/feedback$/.exec(pathname);
  const playbackSessionRevokeMatch = /^\/api\/v2\/playback\/sessions\/([^/]+)\/revoke$/.exec(pathname);
  try {
    const methods = ROUTE_METHODS.get(pathname)
      || (uploadContentMatch ? ['PUT'] : undefined)
      || (albumAudienceMatch ? ['POST'] : undefined)
      || (albumCoverMatch ? ['GET', 'PUT'] : undefined)
      || (sharedAlbumCoverMatch ? ['GET'] : undefined)
      || (albumGrantMatch ? ['POST', 'DELETE'] : undefined)
      || (albumRevokeMatch ? ['DELETE'] : undefined)
      || (sharedAlbumStreamMatch || sharedAlbumMediaMatch || sharedAlbumMatch ? ['GET'] : undefined)
      || (albumDraftMatch ? ['GET', 'DELETE'] : undefined)
      || (trackPublishMatch ? ['POST'] : undefined)
      || (playbackSessionRevokeMatch ? ['POST'] : undefined)
      || (trackMediaMatch ? ['GET'] : undefined)
      || (radioNextMatch ? ['GET'] : undefined)
      || (radioSkipMatch || radioFeedbackMatch ? ['POST'] : undefined)
      || (trackMatch ? ['GET', 'PATCH'] : undefined)
      || (moderationDecisionMatch || claimCounterMatch || uploadCompleteMatch ? ['POST'] : undefined);
    if (!methods) {
      sendJson(res, 404, { error: { code: 'not_found', message: 'Route not found.', request_id: requestId } });
      return;
    }
    // Strict opt-in: only our Pages origin, only known family routes; never
    // allow credentialed cookies or reflect arbitrary origins/headers.
    const familyRoute = pathname === '/api/v2/auth/register-invited' || pathname === '/api/v2/auth/register' || pathname === '/api/v2/auth/login' || pathname === '/api/v2/auth/logout' || pathname === '/api/v2/me/artist' || pathname === '/api/v2/uploads' || pathname === '/api/v2/album-drafts' || pathname === '/api/v2/shared-albums' || uploadContentMatch || uploadCompleteMatch || albumCoverMatch || albumAudienceMatch || sharedAlbumCoverMatch || albumGrantMatch || albumRevokeMatch || sharedAlbumStreamMatch || sharedAlbumMediaMatch || sharedAlbumMatch || albumDraftMatch;
    if (pagesCorsEnabled && familyRoute) {
      res.setHeader('Vary', 'Origin');
      if (req.headers.origin === PAGES_ORIGIN) {
        res.setHeader('Access-Control-Allow-Origin', PAGES_ORIGIN);
        res.setHeader('Access-Control-Expose-Headers', 'Retry-After, Content-Range, Accept-Ranges');
        if (method === 'OPTIONS') {
          const requestedMethod = String(req.headers['access-control-request-method'] || '').toUpperCase();
          const headers = String(req.headers['access-control-request-headers'] || '').split(',').map(value => value.trim().toLowerCase()).filter(Boolean);
          if (!methods.includes(requestedMethod) || headers.some(value => !CORS_HEADERS.has(value))) {
            sendJson(res, 403, { error: { code: 'cors_denied', message: 'Preflight not allowed.', request_id: requestId } });
            return;
          }
          if (!await enforceRateLimit(rateLimiter, PLATFORM_RATE_LIMIT_POLICIES.apiReadIp, requestAddressSubject(req), res, requestId)) return;
          res.setHeader('Access-Control-Allow-Methods', methods.join(', '));
          res.setHeader('Access-Control-Allow-Headers', 'Authorization, Content-Type, Idempotency-Key, Range');
          res.setHeader('Access-Control-Max-Age', '300');
          res.statusCode = 204;
          res.end();
          return;
        }
      }
    }
    if (!methods.includes(method)) {
      res.setHeader('Allow', methods.join(', '));
      sendJson(res, 405, { error: { code: 'method_not_allowed', message: 'Method not allowed.', request_id: requestId } });
      return;
    }

    const policies = requestRateLimitPolicies(method, pathname, {
      trackMediaMatch, trackMatch, uploadCompleteMatch, uploadContentMatch,
    });
    const addressSubject = requestAddressSubject(req);
    for (const policy of policies) {
      if (!await enforceRateLimit(rateLimiter, policy, addressSubject, res, requestId)) return;
    }

    if (FAMILY_ASSETS.has(pathname)) {
      if (!familyUiEnabled || !albumDraftsEnabled) throw new PlatformAuthError('not_found', 404, 'Route not found.');
      const [file, contentType] = FAMILY_ASSETS.get(pathname);
      const content = await readFile(new URL(`./family-web/${file}`, import.meta.url));
      res.setHeader('Content-Type', contentType);
      res.setHeader('Content-Security-Policy', "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' blob:; connect-src 'self' https: http://127.0.0.1:* http://localhost:* http://[::1]:*; media-src 'self' https: http:; base-uri 'none'; form-action 'self'; frame-ancestors 'none'");
      res.setHeader('X-Frame-Options', 'DENY');
      res.statusCode = 200;
      res.end(content);
      return;
    }
    if (pathname === '/metrics') {
      if (!hasMetricsBearer(req, metricsToken)) {
        sendJson(res, 404, { error: { code: 'not_found', message: 'Route not found.', request_id: requestId } });
        return;
      }
      res.statusCode = 200;
      res.setHeader('Content-Type', 'text/plain; version=0.0.4; charset=utf-8');
      res.end(metrics.render());
      return;
    }
    if (pathname === '/api/v2/health') {
      try {
        const { migration: current, ready: schemaReady } = await getPlatformSchemaStatus(pool);
        const rateLimitReady = typeof rateLimiter.ready === 'function' ? await rateLimiter.ready() : true;
        const status = schemaReady && rateLimitReady ? 200 : 503;
        sendJson(res, status, {
          ok: status === 200,
          service: 'vision-platform-api',
          schemaReady,
          migration: current,
          requiredMigration: PLATFORM_SCHEMA_VERSION,
          rateLimitReady: Boolean(rateLimitReady),
        });
      } catch {
        sendJson(res, 503, {
          ok: false,
          service: 'vision-platform-api',
          schemaReady: false,
          migration: null,
          requiredMigration: PLATFORM_SCHEMA_VERSION,
          rateLimitReady: false,
        });
      }
      return;
    }
    if (pathname === '/api/v2/openapi.json') {
      sendJson(res, 200, PLATFORM_OPENAPI);
      return;
    }
    if (pathname === '/api/v2/auth/register-invited') {
      if (!familyInvitationsEnabled) throw new PlatformAuthError('registration_disabled', 403, 'Registration is currently disabled.');
      const body = await readJson(req);
      if (!await enforceRateLimit(rateLimiter, PLATFORM_RATE_LIMIT_POLICIES.registerIdentity, rateLimitIdentitySubject(body.email), res, requestId)) return;
      assertAllowedFields(body, ['email', 'password', 'displayName', 'invitationCode']);
      // A missing code must not silently fall through to open registration.
      const invitationCode = typeof body.invitationCode === 'string' ? body.invitationCode : null;
      const result = await registerWithPassword(pool, body, { secret: signingKey, invitationCode });
      sendJson(res, 201, result);
      return;
    }
    if (pathname === '/api/v2/auth/register') {
      if (!registrationEnabled) throw new PlatformAuthError('registration_disabled', 403, 'Registration is currently disabled.');
      const body = await readJson(req);
      if (!await enforceRateLimit(
        rateLimiter,
        PLATFORM_RATE_LIMIT_POLICIES.registerIdentity,
        rateLimitIdentitySubject(body.email),
        res,
        requestId,
      )) return;
      assertAllowedFields(body, ['email', 'password', 'displayName']);
      const result = await registerWithPassword(pool, body, { secret: signingKey, defaultQuota: publicCreators });
      sendJson(res, 201, result);
      return;
    }
    if (pathname === '/api/v2/auth/login') {
      const body = await readJson(req);
      if (!await enforceRateLimit(
        rateLimiter,
        PLATFORM_RATE_LIMIT_POLICIES.loginIdentity,
        rateLimitIdentitySubject(body.email),
        res,
        requestId,
      )) return;
      assertAllowedFields(body, ['email', 'password']);
      const result = await loginWithPassword(pool, body, { secret: signingKey });
      sendJson(res, 200, result);
      return;
    }
    if (pathname === '/api/v2/auth/refresh') {
      const body = await readJson(req);
      assertAllowedFields(body, ['refreshToken']);
      const result = await rotateRefreshToken(pool, body.refreshToken, { secret: signingKey });
      sendJson(res, 200, result);
      return;
    }
    if (pathname === '/api/v2/auth/logout') {
      const body = await readJson(req);
      assertAllowedFields(body, ['refreshToken']);
      await revokeRefreshToken(pool, body.refreshToken);
      sendJson(res, 200, { ok: true });
      return;
    }
    if (pathname === '/api/v2/me') {
      const user = await getCurrentUser(pool, bearerToken(req), { secret: signingKey });
      if (method === 'GET') {
        sendJson(res, 200, user);
        return;
      }
      const body = await readJson(req);
      assertAllowedFields(body, ['displayName', 'locale', 'country', 'city']);
      sendJson(res, 200, await updateCurrentUserProfile(pool, user.id, body));
      return;
    }
    if (pathname === '/api/v2/me/artist') {
      const user = await getCurrentUser(pool, bearerToken(req), { secret: signingKey });
      const body = await readJson(req);
      assertAllowedFields(body, ['stageName', 'bio', 'links', 'offerVersion', 'rightsConfirmed']);
      const profile = await createArtistProfile(pool, user.id, body);
      sendJson(res, 201, profile);
      return;
    }
    if (pathname === '/api/v2/shared-albums') {
      if (!albumDraftsEnabled) throw new PlatformAuthError('not_found', 404, 'Route not found.');
      const actor = await getCurrentUser(pool, bearerToken(req), { secret: signingKey });
      sendJson(res, 200, await listAccountSharedAlbums(pool, actor, url.searchParams));
      return;
    }
    if (sharedAlbumStreamMatch) {
      if (!albumDraftsEnabled) throw new PlatformAuthError('not_found', 404, 'Route not found.');
      const [albumId, trackId] = [sharedAlbumStreamMatch[1], sharedAlbumStreamMatch[2]];
      const ticket = verifyFamilyStreamTicket(signingKey, url.searchParams.get('ticket'), albumId, trackId);
      const media = await getAccountSharedAlbumMediaObject(pool, ticket, albumId, trackId, ticket.codec);
      if (!storage) throw new PlatformAuthError('storage_unavailable', 503, 'Private media storage is not configured.');
      const range = req.headers.range;
      if (range && (typeof range !== 'string' || range.length > 128 || !/^bytes=(?:[0-9]+-[0-9]*|-[1-9][0-9]*)$/.test(range))) {
        throw new PlatformAuthError('invalid_range', 416, 'Only a single byte range is supported.');
      }
      let object;
      try { object = await storage.getPrivateObjectStream(media.object_key, { range }); }
      catch (error) {
        if (error?.$metadata?.httpStatusCode === 416 || error?.name === 'InvalidRange') throw new PlatformAuthError('invalid_range', 416, 'Range is not satisfiable.');
        if (error?.$metadata?.httpStatusCode === 404 || error?.name === 'NoSuchKey') throw new PlatformAuthError('not_found', 404, 'Album or media not found.');
        throw error;
      }
      res.statusCode = object.status === 206 ? 206 : 200;
      res.setHeader('Content-Type', media.content_type);
      res.setHeader('Accept-Ranges', 'bytes');
      if (object.length !== undefined) res.setHeader('Content-Length', String(object.length));
      if (object.contentRange) res.setHeader('Content-Range', object.contentRange);
      try { await pipeline(object.body, res); }
      catch (error) { if (res.destroyed) return; if (!res.headersSent) throw error; res.destroy(); }
      return;
    }
    if (albumCoverMatch || sharedAlbumCoverMatch) {
      if (!albumDraftsEnabled) throw new PlatformAuthError('not_found', 404, 'Route not found.');
      const actor = await getCurrentUser(pool, bearerToken(req), { secret: signingKey });
      if (albumCoverMatch && method === 'PUT') {
        // Check ownership before buffering or invoking a decoder.
        if (!ALBUM_ID.test(albumCoverMatch[1])) throw new PlatformAuthError('not_found', 404, 'Album or cover not found.');
        const owned = await pool.query('SELECT id FROM album_drafts WHERE id=$1 AND owner_id=$2', [albumCoverMatch[1], actor.id]);
        if (!owned.rows.length) throw new PlatformAuthError('not_found', 404, 'Album or cover not found.');
        const contentType = String(req.headers['content-type'] || '').split(';', 1)[0].trim().toLowerCase();
        const bytes = await readCoverBytes(req);
        sendJson(res, 200, await putPrivateAlbumCover(pool, actor, albumCoverMatch[1], bytes, contentType, { globalBudgetBytes: publicCreators ? globalUploadBudgetBytes : undefined }));
      } else {
        const bytes = albumCoverMatch
          ? await getPrivateAlbumCover(pool, actor, albumCoverMatch[1])
          : await getAccountSharedAlbumCover(pool, actor, sharedAlbumCoverMatch[1]);
        res.setHeader('Content-Type', 'image/jpeg');
        res.statusCode = 200; res.end(bytes);
      }
      return;
    }
    if (albumGrantMatch || albumRevokeMatch || sharedAlbumMediaMatch || sharedAlbumMatch) {
      if (!albumDraftsEnabled) throw new PlatformAuthError('not_found', 404, 'Route not found.');
      const actor = await getCurrentUser(pool, bearerToken(req), { secret: signingKey });
      if (albumGrantMatch) {
        const body = await readJson(req);
        if (method === 'DELETE') {
          assertAllowedFields(body, ['recipientEmail']);
          await revokeAlbumAccessByEmail(pool, actor, albumGrantMatch[1], body.recipientEmail);
          sendJson(res, 200, { ok: true });
        } else {
          assertAllowedFields(body, ['recipientId', 'recipientEmail', 'rightsConfirmed', 'durationDays']);
          sendJson(res, 200, await grantAlbumAccountAccess(pool, actor, albumGrantMatch[1], body));
        }
      } else if (albumRevokeMatch) {
        await revokeAlbumAccountAccess(pool, actor, albumRevokeMatch[1], albumRevokeMatch[2]);
        sendJson(res, 200, { ok: true });
      } else if (sharedAlbumMediaMatch) {
        const codec = url.searchParams.get('codec') || 'auto';
        if (url.searchParams.get('transport') === 'proxy') {
          if (!storage) throw new PlatformAuthError('storage_unavailable', 503, 'Private media storage is not configured.');
          const media = await getAccountSharedAlbumMediaObject(pool, actor, sharedAlbumMediaMatch[1], sharedAlbumMediaMatch[2], codec);
          const ticket = issueFamilyStreamTicket(signingKey, { userId: actor.id, albumId: sharedAlbumMediaMatch[1], trackId: sharedAlbumMediaMatch[2], codec: media.codec });
          const streamUrl = `/api/v2/shared-albums/${sharedAlbumMediaMatch[1]}/tracks/${sharedAlbumMediaMatch[2]}/stream?ticket=${ticket}`;
          sendJson(res, 200, { trackId: sharedAlbumMediaMatch[2], codec: media.codec, contentType: media.content_type, url: streamUrl, expiresInSeconds: 900, cacheControl: 'private, no-store' });
        } else {
          sendJson(res, 200, await createAccountSharedAlbumMediaUrl(pool, actor, sharedAlbumMediaMatch[1], sharedAlbumMediaMatch[2], { storage, codec }));
        }
      } else if (sharedAlbumMatch) {
        sendJson(res, 200, await getAccountSharedAlbum(pool, actor, sharedAlbumMatch[1]));
      }
      return;
    }
    if (albumAudienceMatch) {
      if (!albumDraftsEnabled) throw new PlatformAuthError('not_found', 404, 'Route not found.');
      const actor = await getCurrentUser(pool, bearerToken(req), { secret: signingKey });
      const body = await readJson(req);
      assertAllowedFields(body, ['audience', 'rightsConfirmed']);
      sendJson(res, 200, await setAlbumAudience(pool, actor, albumAudienceMatch[1], body));
      return;
    }
    if (pathname === '/api/v2/album-drafts' || albumDraftMatch) {
      // Experimental and deliberately not wired to deployment configuration.
      if (!albumDraftsEnabled) throw new PlatformAuthError('not_found', 404, 'Route not found.');
      const actor = await getCurrentUser(pool, bearerToken(req), { secret: signingKey });
      if (!albumDraftMatch && method === 'GET') {
        sendJson(res, 200, await listPrivateAlbumDrafts(pool, actor, url.searchParams));
      } else if (!albumDraftMatch) {
        const body = await readJson(req);
        assertAllowedFields(body, ['title', 'artistDisplay', 'trackIds']);
        sendJson(res, 201, await createPrivateAlbumDraft(pool, actor, body));
      } else if (method === 'GET') {
        sendJson(res, 200, await getPrivateAlbumDraft(pool, actor, albumDraftMatch[1]));
      } else {
        await deletePrivateAlbumDraft(pool, actor, albumDraftMatch[1]);
        sendJson(res, 200, { ok: true });
      }
      return;
    }
    if (pathname === '/api/v2/catalog') {
      sendJson(res, 200, await listPublicCatalog(pool, url.searchParams));
      return;
    }
    if (playbackSessionRevokeMatch) {
      const actor = await getCurrentUser(pool, bearerToken(req), { secret: signingKey });
      const revoked = await revokePlaybackSession(pool, actor.id, playbackSessionRevokeMatch[1]);
      if (!revoked) throw new PlatformAuthError('not_found', 404, 'Playback session not found.');
      sendJson(res, 200, { sessionId: playbackSessionRevokeMatch[1].toLowerCase(), revoked: true });
      return;
    }
    if (pathname === '/api/v2/playback/sessions') {
      const actor = await getCurrentUser(pool, bearerToken(req), { secret: signingKey });
      const body = await readJson(req);
      assertAllowedFields(body, ['trackId']);
      sendJson(res, 201, await createPlaybackSession(pool, actor.id, body.trackId, { secret: signingKey }));
      return;
    }
    if (pathname === '/api/v2/events') {
      const actor = await getCurrentUser(pool, bearerToken(req), { secret: signingKey });
      const body = await readJson(req, MAX_EVENT_JSON_BYTES);
      assertAllowedFields(body, ['events']);
      sendJson(res, 202, await ingestPlayEvents(pool, actor.id, body, { secret: signingKey }));
      return;
    }
    if (pathname === '/api/v2/recommendations') {
      const actor = await getCurrentUser(pool, bearerToken(req), { secret: signingKey });
      sendJson(res, 200, await getRecommendations(pool, actor.id, url.searchParams));
      return;
    }
    if (pathname === '/api/v2/voice/render') {
      const actor = await getCurrentUser(pool, bearerToken(req), { secret: signingKey });
      const body = await readJson(req);
      assertAllowedFields(body, ['scriptId', 'voice']);
      sendJson(res, 200, await renderRadioScript(pool, actor, body, { storage, provider: ttsProvider }));
      return;
    }
    if (pathname === '/api/v2/radio/session') {
      const actor = await getCurrentUser(pool, bearerToken(req), { secret: signingKey });
      const body = await readJson(req);
      assertAllowedFields(body, ['mood', 'genre']);
      sendJson(res, 201, await startRadioSession(pool, actor.id, body, { storage }));
      return;
    }
    if (radioNextMatch) {
      const actor = await getCurrentUser(pool, bearerToken(req), { secret: signingKey });
      const aheadSeconds = url.searchParams.has('ahead') ? Number(url.searchParams.get('ahead')) : 900;
      sendJson(res, 200, await getRadioSchedule(pool, radioNextMatch[1], actor.id, { storage, aheadSeconds }));
      return;
    }
    if (radioFeedbackMatch) {
      const actor = await getCurrentUser(pool, bearerToken(req), { secret: signingKey });
      const body = await readJson(req);
      assertAllowedFields(body, ['segmentId', 'reaction']);
      sendJson(res, 200, await recordRadioFeedback(pool, radioFeedbackMatch[1], actor.id, body));
      return;
    }
    if (radioSkipMatch) {
      const actor = await getCurrentUser(pool, bearerToken(req), { secret: signingKey });
      const body = await readJson(req);
      assertAllowedFields(body, ['segmentId']);
      const feedback = await skipRadioSegment(pool, radioSkipMatch[1], actor.id, body.segmentId);
      const schedule = await getRadioSchedule(pool, radioSkipMatch[1], actor.id, { storage });
      sendJson(res, 200, { feedback, schedule });
      return;
    }
    if (pathname === '/api/v2/uploads') {
      if (!uploadsEnabled) throw new PlatformAuthError('uploads_disabled', 403, 'Uploads are currently disabled.');
      const actor = await getCurrentUser(pool, bearerToken(req), { secret: signingKey });
      if (publicCreators) await pool.query('INSERT INTO user_quotas (user_id, storage_limit_bytes, monthly_upload_limit) VALUES ($1,$2,$3) ON CONFLICT (user_id) DO NOTHING', [actor.id, 1073741824, 40]);
      const body = await readJson(req);
      assertAllowedFields(body, ['title', 'artistDisplay', 'contentType', 'sizeBytes']);
      const idempotencyKey = req.headers['idempotency-key'];
      sendJson(res, 201, await createUploadIntent(pool, actor, body, {
        storage, maxUploadBytes, idempotencyKey, globalBudgetBytes: publicCreators ? globalUploadBudgetBytes : undefined,
      }));
      return;
    }
    if (uploadContentMatch) {
      if (!albumDraftsEnabled || !uploadsEnabled) throw new PlatformAuthError('not_found', 404, 'Route not found.');
      const actor = await getCurrentUser(pool, bearerToken(req), { secret: signingKey });
      sendJson(res, 200, await uploadIntentContent(pool, uploadContentMatch[1], actor, req, { storage }));
      return;
    }
    if (uploadCompleteMatch) {
      if (!uploadsEnabled) throw new PlatformAuthError('uploads_disabled', 403, 'Uploads are currently disabled.');
      const actor = await getCurrentUser(pool, bearerToken(req), { secret: signingKey });
      sendJson(res, 200, await completeUploadIntent(pool, uploadCompleteMatch[1], actor, { storage }));
      return;
    }
    if (trackMediaMatch) {
      const actor = req.headers.authorization
        ? await getCurrentUser(pool, bearerToken(req), { secret: signingKey })
        : null;
      const codec = url.searchParams.get('codec') ?? 'auto';
      sendJson(res, 200, await createTrackMediaUrl(pool, trackMediaMatch[1], actor, { storage, codec }));
      return;
    }
    if (pathname === '/api/v2/moderation/queue') {
      const actor = await getCurrentUser(pool, bearerToken(req), { secret: signingKey });
      const status = url.searchParams.get('status') ?? undefined;
      const limit = url.searchParams.has('limit') ? url.searchParams.get('limit') : 50;
      const offset = url.searchParams.has('offset') ? url.searchParams.get('offset') : 0;
      sendJson(res, 200, { items: await listModerationQueue(pool, actor, { status, limit, offset }) });
      return;
    }
    if (moderationDecisionMatch) {
      const actor = await getCurrentUser(pool, bearerToken(req), { secret: signingKey });
      const body = await readJson(req);
      assertAllowedFields(body, ['decision', 'reason']);
      sendJson(res, 200, await decideModeration(pool, moderationDecisionMatch[1], actor, body, { requestId }));
      return;
    }
    if (pathname === '/api/v2/claims') {
      const body = await readJson(req);
      assertAllowedFields(body, ['trackId', 'claimantEmail', 'claimantName', 'evidenceUrl', 'claimText']);
      sendJson(res, 201, await createRightsClaim(pool, body, { requestId }));
      return;
    }
    if (claimCounterMatch) {
      const actor = await getCurrentUser(pool, bearerToken(req), { secret: signingKey });
      const body = await readJson(req);
      assertAllowedFields(body, ['counterNoticeText']);
      sendJson(res, 200, await fileCounterNotice(pool, claimCounterMatch[1], actor, body, { requestId }));
      return;
    }
    if (pathname === '/api/v2/admin/claims') {
      const actor = await getCurrentUser(pool, bearerToken(req), { secret: signingKey });
      const status = url.searchParams.get('status') ?? undefined;
      const limit = url.searchParams.has('limit') ? url.searchParams.get('limit') : 50;
      const offset = url.searchParams.has('offset') ? url.searchParams.get('offset') : 0;
      sendJson(res, 200, { items: await listRightsClaims(pool, actor, { status, limit, offset }) });
      return;
    }
    if (trackPublishMatch) {
      const actor = await getCurrentUser(pool, bearerToken(req), { secret: signingKey });
      const body = await readJson(req);
      assertAllowedFields(body, ['rightsConfirmed', 'offerVersion']);
      sendJson(res, 202, await requestTrackPublication(pool, trackPublishMatch[1], actor, body, { requestId }));
      return;
    }
    if (trackMatch) {
      if (method === 'GET') {
        const actor = req.headers.authorization
          ? await getCurrentUser(pool, bearerToken(req), { secret: signingKey })
          : null;
        sendJson(res, 200, await getTrackForActor(pool, trackMatch[1], actor));
        return;
      }
      const actor = await getCurrentUser(pool, bearerToken(req), { secret: signingKey });
      const body = await readJson(req);
      assertAllowedFields(body, ['title', 'artistDisplay', 'album', 'genre', 'mood']);
      sendJson(res, 200, await updateTrackMetadata(pool, trackMatch[1], actor, body, { requestId }));
      return;
    }
  } catch (error) {
    if (error instanceof PlatformAuthError) {
      sendJson(res, error.status, {
        error: { code: error.code, message: error.message, request_id: requestId },
      });
      return;
    }
    if (error instanceof PlatformRateLimitUnavailableError) {
      sendJson(res, 503, {
        error: { code: 'rate_limit_unavailable', message: 'Request protection is temporarily unavailable.', request_id: requestId },
      });
      return;
    }
    console.error(JSON.stringify({
      level: 'error',
      event: 'platform_http_request_error',
      requestId,
      method,
      route: platformMetricRoute(pathname),
      errorName: error?.name,
      errorCode: error?.code,
    }));
    sendJson(res, 500, {
      error: { code: 'internal_error', message: 'An internal error occurred.', request_id: requestId },
    });
  }
}
