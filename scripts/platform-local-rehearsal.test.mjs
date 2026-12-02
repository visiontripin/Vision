import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { copyPackageTree, isolatedCompose } from './platform-local-rehearsal.mjs';

const image = `vision-rehearsal-${'a'.repeat(24)}:test`;
const original = readFileSync(new URL('../compose.platform.local.yml', import.meta.url), 'utf8');

test('copies nested package files into a Unicode path', () => {
  const temp = mkdtempSync(path.join(os.tmpdir(), 'vision-copy-'));
  try {
    const source = path.join(temp, 'source');
    const target = path.join(temp, 'Рабочий стол', 'destination');
    mkdirSync(path.join(source, 'scripts'), { recursive: true });
    writeFileSync(path.join(source, 'scripts', 'test.mjs'), 'test');
    copyPackageTree(source, target);
    assert.equal(readFileSync(path.join(target, 'scripts', 'test.mjs'), 'utf8'), 'test');
  } finally { rmSync(temp, { recursive: true, force: true }); }
});

test('rehearsal removes host ports and uses a unique image without changing the source', () => {
  const result = isolatedCompose(original, image);
  assert.doesNotMatch(result, /^\s*ports\s*:/m);
  assert.doesNotMatch(result, /vision-platform-local:dev/);
  assert.equal(result.split(image).length - 1, 3);
  assert.match(original, /127\.0\.0\.1:4400:4400/);
  const crlf = isolatedCompose(original.replace(/\r?\n/g, '\r\n'), image);
  assert.equal(crlf, result);
  assert.match(result, /PLATFORM_REGISTRATION_ENABLED: "0"/);
  assert.match(result, /PLATFORM_UPLOADS_ENABLED: "0"/);
});

test('build context excludes local secrets and backup bundles', () => {
  const ignore = readFileSync(new URL('../.dockerignore', import.meta.url), 'utf8');
  assert.match(ignore, /^\.env\.platform\.local$/m);
  assert.match(ignore, /^backups\/?$/m);
});

test('rehearsal refuses altered mappings, new ports and invalid image names', () => {
  assert.throws(() => isolatedCompose(original.replace('127.0.0.1:4400:4400', '0.0.0.0:4400:4400'), image));
  assert.throws(() => isolatedCompose(original.replace('127.0.0.1:4402:4402', '0.0.0.0:4402:4402'), image));
  assert.throws(() => isolatedCompose(original + '\n    ports:\n      - "1234:1234"\n', image));
  assert.throws(() => isolatedCompose(original, 'vision-platform-local:dev'));
});
