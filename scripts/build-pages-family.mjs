#!/usr/bin/env node
// Opt-in GitHub Pages integration. Only a reviewed, repository-pinned HTTPS
// origin is accepted; invitation/query-string values can never select a server.
// Builds the Platform v2 family client into `<outDir>/family/` while preserving
// the local-first VISION Hybrid SPA (`apps/web`) at the Pages root (`<outDir>/`).
import { readFile, mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

export function validateFamilyBackend(config) {
  if (!config || typeof config !== 'object' || Array.isArray(config) || Object.keys(config).length !== 1 || !Object.hasOwn(config, 'apiOrigin')) throw new Error('Invalid family backend configuration.');
  if (config.apiOrigin === null) return null;
  if (typeof config.apiOrigin !== 'string' || config.apiOrigin.length > 253) throw new Error('Invalid family backend origin.');
  let origin;
  try { origin = new URL(config.apiOrigin); } catch { throw new Error('Invalid family backend origin.'); }
  if (origin.protocol !== 'https:' || origin.origin !== config.apiOrigin || origin.username || origin.password || origin.hostname === 'localhost' || origin.hostname.endsWith('.localhost') || !origin.hostname.includes('.') || /^\d+(?:\.\d+){3}$/.test(origin.hostname) || origin.hostname.includes(':')) {
    throw new Error('Family backend must be a canonical HTTPS DNS origin, without path, credentials or IP address.');
  }
  return origin.origin;
}

export async function buildPagesFamily({ root = ROOT, outDir = process.env.OUT_DIR || 'dist-pages' } = {}) {
  const config = JSON.parse(await readFile(path.join(root, 'apps/web/family-backend.json'), 'utf8'));
  const origin = validateFamilyBackend(config);
  if (origin === null) return false;
  const dir = path.resolve(root, 'apps/web', outDir);
  const source = path.join(root, 'services/api/src/platform/family-web');
  const familyDir = path.join(dir, 'family');
  const assets = path.join(familyDir, 'family-assets');
  await mkdir(assets, { recursive: true });
  const index = (await readFile(path.join(source, 'index.html'), 'utf8'))
    .replace('href="/family/style.css"', 'href="./family-assets/style.css"')
    .replace('src="/family/app.mjs"', 'src="./family-assets/app.mjs"')
    .replace('href="/family"', 'href="./"');
  const original = await readFile(path.join(source, 'app.mjs'), 'utf8');
  const needle = 'const backendOrigin = location.origin;';
  if (original.split(needle).length !== 2) throw new Error('Unexpected family client: cannot safely pin backend.');
  const app = original.replace(needle, `const backendOrigin = ${JSON.stringify(origin)};`);
  await writeFile(path.join(assets, 'app.mjs'), app);
  await writeFile(path.join(assets, 'style.css'), await readFile(path.join(source, 'style.css')));
  await writeFile(path.join(assets, 'hero.jpg'), await readFile(path.join(source, 'hero.jpg')));
  await writeFile(path.join(familyDir, 'index.html'), index);
  return true;
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  const enabled = await buildPagesFamily();
  console.log(enabled ? 'Family Pages client built at /family/ with a pinned HTTPS backend origin.' : 'Family Pages integration is disabled: no trusted HTTPS backend is configured.');
}
