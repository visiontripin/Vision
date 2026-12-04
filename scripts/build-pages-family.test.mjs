import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, readFile, writeFile, rm, cp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { buildPagesFamily, validateFamilyBackend } from './build-pages-family.mjs';

const source = path.resolve('services/api/src/platform/family-web');
test('Pages family origin must be explicitly pinned to a canonical HTTPS DNS origin', () => {
  assert.equal(validateFamilyBackend({ apiOrigin: null }), null);
  assert.equal(validateFamilyBackend({ apiOrigin: 'https://media.example.test' }), 'https://media.example.test');
  for (const apiOrigin of ['http://media.example.test', 'https://localhost', 'https://localhost.evil.localhost', 'https://127.0.0.1', 'https://[::1]', 'https://name:secret@media.example.test', 'https://media.example.test/path', 'https://media.example.test/?server=bad', 'https://media.example.test/', 'https://media.example.test#secret']) {
    assert.throws(() => validateFamilyBackend({ apiOrigin }), undefined, apiOrigin);
  }
  assert.throws(() => validateFamilyBackend({ apiOrigin: null, extra: true }));
});

test('enabled build preserves root VISION web app and mounts family client at /family/ with pinned backend', async () => {
  const root = await mkdtemp(path.join(tmpdir(), 'vision-pages-family-'));
  try {
    const web = path.join(root, 'apps/web');
    await mkdir(path.join(web, 'dist-pages'), { recursive: true });
    await mkdir(path.join(root, 'services/api/src/platform'), { recursive: true });
    await cp(source, path.join(root, 'services/api/src/platform/family-web'), { recursive: true });
    await writeFile(path.join(web, 'dist-pages/index.html'), 'existing root vision spa');
    await writeFile(path.join(web, 'family-backend.json'), JSON.stringify({ apiOrigin: null }));
    assert.equal(await buildPagesFamily({ root }), false);
    assert.equal(await readFile(path.join(web, 'dist-pages/index.html'), 'utf8'), 'existing root vision spa');
    await writeFile(path.join(web, 'family-backend.json'), JSON.stringify({ apiOrigin: 'https://media.example.test' }));
    assert.equal(await buildPagesFamily({ root }), true);
    assert.equal(await readFile(path.join(web, 'dist-pages/index.html'), 'utf8'), 'existing root vision spa');
    const html = await readFile(path.join(web, 'dist-pages/family/index.html'), 'utf8');
    const script = await readFile(path.join(web, 'dist-pages/family/family-assets/app.mjs'), 'utf8');
    assert.match(html, /\.\/family-assets\/app\.mjs/);
    assert.ok((await readFile(path.join(web, 'dist-pages/family/family-assets/hero.jpg'))).length > 0);
    assert.match(script, /const backendOrigin = "https:\/\/media\.example\.test"/);
    assert.doesNotMatch(script, /searchParams\.get\(['"](?:server|backend|api)/);
    assert.match(script, /redirect: 'error'/);
    assert.doesNotMatch(script, /const listenerOnly = true;/);
    assert.match(script, /register-invited/);
  } finally { await rm(root, { recursive: true, force: true }); }
});

test('configured family Pages backend is a canonical HTTPS origin, not a runtime-controlled URL', async () => {
  const config = JSON.parse(await readFile('apps/web/family-backend.json', 'utf8'));
  assert.equal(validateFamilyBackend(config), 'https://operator.tail6c1212.ts.net');
});
