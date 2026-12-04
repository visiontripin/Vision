#!/usr/bin/env node
// Prevent Pages from replacing the current site with a family client that cannot
// reach its pinned backend. Reachability/CORS is not a security review.
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { validateFamilyBackend } from './build-pages-family.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PAGE_ORIGIN = 'https://visiontripin.github.io';

// Publish only fixed classifications, not raw network errors or request URLs.
export function classifyPreflightFailure(error) {
  const code = error?.cause?.code;
  if (error?.name === 'TimeoutError' || error?.name === 'AbortError' || code === 'UND_ERR_CONNECT_TIMEOUT') return 'timeout';
  if (['ENOTFOUND', 'EAI_AGAIN'].includes(code)) return 'dns';
  if (['ECONNREFUSED', 'ECONNRESET', 'EHOSTUNREACH', 'ENETUNREACH', 'EPIPE'].includes(code)) return 'connection';
  if (['CERT_HAS_EXPIRED', 'CERT_NOT_YET_VALID', 'DEPTH_ZERO_SELF_SIGNED_CERT', 'SELF_SIGNED_CERT_IN_CHAIN', 'UNABLE_TO_VERIFY_LEAF_SIGNATURE', 'CERT_UNTRUSTED', 'ERR_TLS_CERT_ALTNAME_INVALID'].includes(code)) return 'certificate';
  return 'other';
}

export async function checkPagesBackend(config, { fetchImpl = fetch, signal = AbortSignal.timeout(12000) } = {}) {
  const origin = validateFamilyBackend(config);
  if (!origin) return false;
  let response;
  try {
    response = await fetchImpl(`${origin}/api/v2/auth/login`, {
      method: 'OPTIONS', redirect: 'error', credentials: 'omit', signal,
      headers: { Origin: PAGE_ORIGIN, 'Access-Control-Request-Method': 'POST', 'Access-Control-Request-Headers': 'content-type' },
    });
  } catch (error) {
    throw new Error(`Family backend HTTPS preflight failed (${classifyPreflightFailure(error)}). Keep the existing Pages site; check the tunnel, DNS and certificate.`);
  }
  const methods = (response.headers.get('access-control-allow-methods') || '').split(',').map(x => x.trim().toUpperCase());
  const headers = (response.headers.get('access-control-allow-headers') || '').split(',').map(x => x.trim().toLowerCase());
  if (response.status !== 204 || response.headers.get('access-control-allow-origin') !== PAGE_ORIGIN ||
      response.headers.get('access-control-allow-credentials') === 'true' || !methods.includes('POST') || !headers.includes('content-type')) {
    throw new Error(`Family backend returned an invalid Pages preflight (HTTP ${Number.isInteger(response.status) ? response.status : 'unknown'}). Keep the existing Pages site and check the gateway.`);
  }
  return true;
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  const allowOffline = process.argv.includes('--allow-offline');
  try {
    const config = JSON.parse(await readFile(path.join(ROOT, 'apps/web/family-backend.json'), 'utf8'));
    validateFamilyBackend(config);
    const checked = await checkPagesBackend(config);
    console.log(checked ? 'Family backend HTTPS preflight passed; security and device acceptance remain separate.' : 'Family backend is disabled; existing local-first Pages build remains selected.');
  } catch (error) {
    const message = error?.message || 'Family backend check failed.';
    if (allowOffline && message.startsWith('Family backend HTTPS preflight failed (')) {
      console.warn(`${message} Root local-first web app will still deploy; /family/ will reconnect once the gateway is online.`);
    } else {
      console.error(message);
      process.exitCode = 1;
    }
  }
}
