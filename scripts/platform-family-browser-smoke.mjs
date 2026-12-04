#!/usr/bin/env node
// Disposable CI stack ONLY. Exercises real browser controls and audio; it
// creates synthetic accounts/media and must never run on a real installation.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdtemp, mkdir, readFile, writeFile, cp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createServer as createHttpsServer } from 'node:https';
import { request as httpRequest } from 'node:http';
import { buildPagesFamily } from './build-pages-family.mjs';
import { chromium } from 'playwright-core';

if (process.env.PLATFORM_DISPOSABLE_SMOKE !== '1') throw new Error('Refusing to create synthetic accounts or media outside the disposable CI stack.');

const base = 'http://127.0.0.1:4400';
const pagesTest = process.env.PLATFORM_PAGES_SMOKE === '1';
const publicCreators = process.env.PLATFORM_PUBLIC_CREATORS_SMOKE === '1';
if (publicCreators && !pagesTest) throw new Error('Public creator test requires synthetic Pages mode.');
const binary = process.env.CHROME_BIN || ['/usr/bin/google-chrome', '/usr/bin/chromium-browser', '/usr/bin/chromium'].find(existsSync);
assert.ok(binary && existsSync(binary), 'Chrome/Chromium is required for browser acceptance');
function command(command, args, options = {}) {
  const p = spawnSync(command, args, { maxBuffer: 4 * 1024 * 1024, ...options });
  assert.equal(p.status, 0, 'Synthetic fixture or invitation command failed');
  return p.stdout;
}
function issue() {
  const code = command(process.execPath, ['scripts/platform-local.mjs', 'family-invite'], { encoding: 'utf8' }).trim();
  assert.match(code, /^[A-Za-z0-9_-]{43}$/);
  return code;
}
function fixture(args) {
  return command('docker', ['compose', '--env-file', '.env.platform.local', '-f', 'compose.platform.local.yml', 'exec', '-T', 'api', ...args]);
}
const audio = fixture(['ffmpeg', '-v', 'error', '-f', 'lavfi', '-i', 'sine=frequency=330:duration=3', '-f', 'mp3', 'pipe:1']);
const cover = fixture(['node', '--input-type=module', '-e', "import sharp from 'sharp';process.stdout.write(await sharp({create:{width:24,height:24,channels:3,background:'#546a42'}}).png().toBuffer());"]);
const suffix = randomUUID();
const password = 'synthetic browser password only 123!';
// Only this synthetic HTTPS endpoint resolves to loopback. Disable Chromium's
// local-network permission prompt in this disposable test, not in production.
// CORS remains active and is separately checked with a hostile origin below.
let tempRoot;
let proxy;
let pagesDirectory;
const proxyEvents = [];
let siteUrl = `${base}/family`;
if (pagesTest) {
  tempRoot = await mkdtemp(path.join(os.tmpdir(), 'vision-pages-browser-'));
  const key = path.join(tempRoot, 'key.pem'), cert = path.join(tempRoot, 'cert.pem');
  command('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-keyout', key, '-out', cert, '-days', '1', '-subj', '/CN=family.example.test']);
  proxy = createHttpsServer({ key: await readFile(key), cert: await readFile(cert) }, (req, res) => {
    proxyEvents.push(`${req.method} ${String(req.url || '').split('?')[0]} origin=${req.headers.origin || '-'} preflight=${req.headers['access-control-request-method'] || '-'} private-network=${req.headers['access-control-request-private-network'] || '-'}`);
    const upstream = httpRequest({ host: '127.0.0.1', port: 4402, method: req.method, path: req.url, headers: req.headers }, upstreamResponse => {
      res.writeHead(upstreamResponse.statusCode || 502, upstreamResponse.headers);
      upstreamResponse.pipe(res);
    });
    upstream.on('error', () => { if (!res.headersSent) res.writeHead(502); res.end(); });
    req.pipe(upstream);
  });
  await new Promise((resolve, reject) => { proxy.once('error', reject); proxy.listen(0, '127.0.0.1', resolve); });
  const backend = `https://family.example.test:${proxy.address().port}`;
  const web = path.join(tempRoot, 'apps/web');
  await mkdir(path.join(web, 'dist-pages'), { recursive: true });
  await mkdir(path.join(tempRoot, 'services/api/src/platform'), { recursive: true });
  await cp('services/api/src/platform/family-web', path.join(tempRoot, 'services/api/src/platform/family-web'), { recursive: true });
  await writeFile(path.join(web, 'family-backend.json'), JSON.stringify({ apiOrigin: backend }));
  await buildPagesFamily({ root: tempRoot });
  pagesDirectory = path.join(web, 'dist-pages');
  siteUrl = 'https://visiontripin.github.io/Vision/family/';
}
const browser = await chromium.launch({ executablePath: binary, headless: true, args: ['--no-sandbox', '--autoplay-policy=no-user-gesture-required', ...(pagesTest ? ['--no-proxy-server', '--host-resolver-rules=MAP family.example.test 127.0.0.1', '--disable-features=LocalNetworkAccessChecks'] : [])] });
const contexts = [];
try {
  if (pagesTest) {
    const hostile = await browser.newContext({ ignoreHTTPSErrors: true }); contexts.push(hostile);
    await hostile.route('https://evil.example/**', route => route.fulfill({ status: 200, contentType: 'text/html', body: '<!doctype html><title>Synthetic hostile origin</title>' }));
    const hostilePage = await hostile.newPage();
    await hostilePage.goto('https://evil.example/');
    const accepted = await hostilePage.evaluate(async origin => {
      try { await fetch(`${origin}/api/v2/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' }); return true; }
      catch { return false; }
    }, `https://family.example.test:${proxy.address().port}`);
    assert.equal(accepted, false, 'CORS must reject a hostile origin even in the synthetic loopback test');
  }
  async function account(name, ownerLocal = false) {
    const context = await browser.newContext({ ignoreHTTPSErrors: pagesTest }); contexts.push(context);
    if (pagesTest) {
      await context.route('https://visiontripin.github.io/**', async route => {
        const pathname = new URL(route.request().url()).pathname;
        const files = {
          '/Vision/family/': ['family/index.html', 'text/html'],
          '/Vision/family/family-assets/app.mjs': ['family/family-assets/app.mjs', 'text/javascript'],
          '/Vision/family/family-assets/style.css': ['family/family-assets/style.css', 'text/css'],
          '/Vision/family/family-assets/hero.jpg': ['family/family-assets/hero.jpg', 'image/jpeg'],
        };
        const file = files[pathname];
        if (!file) return route.fulfill({ status: 404, body: 'Not found' });
        return route.fulfill({ status: 200, contentType: file[1], body: await readFile(path.join(pagesDirectory, file[0])) });
      });
    }
    const page = await context.newPage();
    const diagnostics = [];
    page.on('requestfailed', request => { diagnostics.push(`request-failed ${new URL(request.url()).pathname} ${request.failure()?.errorText || 'unknown'}`); });
    page.on('response', response => { const url = new URL(response.url()); if (url.pathname.startsWith('/api/v2/')) diagnostics.push(`response ${url.pathname} ${response.status()}`); });
    page.on('pageerror', error => { diagnostics.push(`page-error ${error.name}`); });
    page.on('console', message => { if (message.type() === 'error') diagnostics.push(`console ${message.text().replace(/https?:\/\/[^\s]+/g, '[url]').slice(0, 500)}`); });
    await page.goto(ownerLocal ? `${base}/family` : siteUrl);
    await page.locator('.register-panel summary').click();
    const form = page.locator('#register-form');
    if (!publicCreators) await form.locator('[name=invitationCode]').fill(issue());
    await form.locator('[name=displayName]').fill(name);
    await form.locator('[name=email]').fill(`${name}-${suffix}@example.test`);
    await form.locator('[name=password]').fill(password);
    await form.locator('button').click();
    try { await page.getByText('Аккаунт создан. Теперь войдите со своим паролем.').waitFor(); }
    catch { throw new Error(`Registration UI failed: ${await page.locator('#status').innerText()}; ${diagnostics.slice(-12).join('; ')}; proxy=${proxyEvents.slice(-8).join('; ')}`); }
    await page.locator('#login-form [name=password]').fill(password);
    await page.locator('#login-button').click();
    await page.locator('#album-panel').waitFor({ state: 'visible' });
    return { context, page, diagnostics, email: `${name}-${suffix}@example.test` };
  }
  const owner = await account('browserowner', pagesTest && !publicCreators);
  const listener = await account('browserlistener');
  await owner.page.locator('#upload-panel summary').click();
  const form = owner.page.locator('#upload-form');
  await form.locator('[name=title]').fill('Browser synthetic album');
  await form.locator('[name=artist]').fill(`Browser ${suffix}`);
  await form.locator('[name=privateAlbum]').check();
  await form.locator('[name=recipient]').fill(listener.email);
  await form.locator('[name=rights]').check();
  await form.locator('[name=files]').setInputFiles([{ name: 'first.mp3', mimeType: 'audio/mpeg', buffer: audio }, { name: 'second.mp3', mimeType: 'audio/mpeg', buffer: audio }]);
  await form.locator('[name=cover]').setInputFiles({ name: 'cover.png', mimeType: 'image/png', buffer: cover });
  await form.locator('#upload-button').click();
  try { await owner.page.locator('#share-result').waitFor({ state: 'visible', timeout: 120000 }); }
  catch { throw new Error(`Upload UI failed: ${await owner.page.locator('#status').innerText()}; ${owner.diagnostics.slice(-12).join('; ')}; proxy=${proxyEvents.slice(-12).join('; ')}`); }
  const invitation = await owner.page.locator('#share-link').inputValue();
  assert.ok(invitation.startsWith(`${pagesTest && !publicCreators ? `${base}/family` : siteUrl}?album=`));
  // Navigation clears in-memory tokens; the listener must sign in again.
  let sharedStatus = null;
  listener.page.on('response', response => { if (new URL(response.url()).pathname.startsWith('/api/v2/shared-albums/')) sharedStatus = response.status(); });
  // Listener visits the ordinary site root, not a per-album URL.
  await listener.page.goto(siteUrl);
  await listener.page.locator('#login-form [name=email]').fill(listener.email);
  await listener.page.locator('#login-form [name=password]').fill(password);
  await listener.page.locator('#login-button').click();
  await listener.page.locator('#album-panel').waitFor({ state: 'visible' });
  // The owner may share before processing finishes. The root-page account
  // library should show only ready albums, without needing an invitation URL.
  const deadline = Date.now() + 90000;
  while (!(await listener.page.locator('#shared-albums button').count()) && Date.now() < deadline) {
    await listener.page.waitForTimeout(1500);
    const [response] = await Promise.all([
      listener.page.waitForResponse(response => new URL(response.url()).pathname === '/api/v2/shared-albums'),
      listener.page.locator('#refresh-shared').click(),
    ]);
    assert.equal(response.status(), 200);
    const payload = await response.json();
    if (payload.items.length) {
      await listener.page.locator('#shared-albums button').first().waitFor({ state: 'visible', timeout: 10000 });
      break;
    }
  }
  if (!(await listener.page.locator('#shared-albums button').count())) {
    const albumId = new URL(invitation).searchParams.get('album');
    assert.match(albumId || '', /^[0-9a-f-]{36}$/);
    const sql = `SELECT t.status,t.visibility,t.fingerprint->>'ingestComplete' AS ingest, count(tv.id) AS variants FROM album_draft_tracks dt JOIN tracks t ON t.id=dt.track_id LEFT JOIN track_variants tv ON tv.track_id=t.id WHERE dt.album_id='${albumId}' GROUP BY t.id ORDER BY t.created_at`;
    const details = command('docker', ['compose', '--env-file', '.env.platform.local', '-f', 'compose.platform.local.yml', 'exec', '-T', 'database', 'sh', '-c', 'exec psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -Atc "$1"', 'sh', sql], { encoding: 'utf8' }).trim();
    throw new Error(`Album did not appear in listener library: ${await listener.page.locator('#shared-empty').innerText()}; track status|visibility|ingest|variants: ${details}`);
  }
  await listener.page.locator('#shared-albums button').first().click();
  await listener.page.locator('#tracks button').first().waitFor({ state: 'visible', timeout: 10000 });
  assert.equal(await listener.page.locator('#tracks button').count(), 2);
  await listener.page.locator('#album-cover').waitFor({ state: 'visible' });
  await listener.page.locator('#play-album').click();
  await listener.page.waitForFunction(() => {
    const audio = document.querySelector('#audio');
    return audio && !audio.paused && audio.currentTime > 0.1;
  }, null, { timeout: 30000 });
  // Natural ended event must fetch a new ticket and start the second track.
  await listener.page.waitForFunction(() => {
    const audio = document.querySelector('#audio');
    return document.querySelector('#now-playing')?.textContent === 'second' && audio && !audio.paused && audio.currentTime > 0.1;
  }, null, { timeout: 30000 });
  // Go back with a fresh ticket, then manually skip forward again.
  await listener.page.locator('#previous-track').click();
  await listener.page.waitForFunction(() => document.querySelector('#now-playing')?.textContent === 'first', null, { timeout: 10000 });
  await listener.page.locator('#next-track').click();
  await listener.page.waitForFunction(() => document.querySelector('#now-playing')?.textContent === 'second', null, { timeout: 10000 });
  await owner.page.locator('#revoke-link').click();
  await owner.page.getByText('Доступ отозван. Уже полученные данные отозвать нельзя.').first().waitFor();
  await listener.page.locator('#shared-albums button').first().click();
  await listener.page.getByText('Альбом недоступен: проверьте приглашение или попробуйте позже.').waitFor();
  // No personal grant: owner opens the already uploaded album to all accounts.
  await owner.page.locator('#library-panel').evaluate(element => { element.open = true; });
  await owner.page.locator('#refresh-drafts').click();
  await owner.page.waitForFunction(() => document.querySelector('#draft-access-form select')?.options.length > 1, null, { timeout: 10000 });
  await owner.page.locator('#draft-access-form select').selectOption({ index: 1 });
  await owner.page.locator('#draft-access-form [name=publishRights]').check();
  await owner.page.locator('#make-public').click();
  await owner.page.getByText('Альбом открыт для зарегистрированных пользователей после обработки.').waitFor();
  await listener.page.locator('#refresh-shared').click();
  await listener.page.locator('#shared-albums button').first().waitFor({ state: 'visible', timeout: 10000 });
  await listener.page.locator('#shared-albums button').first().click();
  await listener.page.locator('#play-album').waitFor({ state: 'visible', timeout: 10000 });
  await listener.page.locator('#play-album').click();
  await listener.page.waitForFunction(() => { const audio = document.querySelector('#audio'); return audio && !audio.paused && audio.currentTime > 0.1; }, null, { timeout: 30000 });
  await owner.page.locator('#make-private').click();
  await owner.page.getByText('Альбом приватный. Ранее выданные доступы остаются активными до отзыва или окончания срока.').waitFor();
  await listener.page.locator('#shared-albums button').first().click();
  await listener.page.getByText('Альбом недоступен: проверьте приглашение или попробуйте позже.').waitFor();

  assert.equal(await listener.page.evaluate(() => localStorage.length + sessionStorage.length), 0);
  console.log(`Real Chromium (${pagesTest ? 'synthetic cross-origin Pages' : 'local'}): self-registration, two-file album, cover, consecutive playback and account access revocation passed on disposable stack.`);
} finally {
  for (const context of contexts) await context.close();
  await browser.close();
  if (proxy) await new Promise(resolve => proxy.close(resolve));
  if (tempRoot) await rm(tempRoot, { recursive: true, force: true });
}
