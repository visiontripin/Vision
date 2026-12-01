import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { isolatedCompose } from './platform-local-rehearsal.mjs';

const image = `vision-rehearsal-${'a'.repeat(24)}:test`;
const original = readFileSync(new URL('../compose.platform.local.yml', import.meta.url), 'utf8');

test('rehearsal removes host ports and uses a unique image without changing the source', () => {
  const result = isolatedCompose(original, image);
  assert.doesNotMatch(result, /^\s*ports\s*:/m);
  assert.doesNotMatch(result, /vision-platform-local:dev/);
  assert.equal(result.split(image).length - 1, 2);
  assert.match(original, /127\.0\.0\.1:4400:4400/);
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
  assert.throws(() => isolatedCompose(original + '\n    ports:\n      - "1234:1234"\n', image));
  assert.throws(() => isolatedCompose(original, 'vision-platform-local:dev'));
});
