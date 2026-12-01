// Tests exactly the packaged runtime and scripts on a Unicode Windows path,
// with a synthetic verified backup. It does not run Docker or use user data.
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { copyPackageTree } from './platform-local-rehearsal.mjs';

const release = path.resolve(process.argv[2] || 'release');
const scratch = mkdtempSync(path.join(os.tmpdir(), 'vision-smoke-'));
const root = path.join(scratch, 'Рабочий стол', 'vision-test');
const backup = path.join(root, 'backups', 'тестовая копия');
try {
  mkdirSync(root, { recursive: true });
  for (const name of ['scripts', 'services', 'package.json', 'package-lock.json', 'Dockerfile.platform', 'compose.platform.local.yml', 'dockerignore.template']) {
    copyPackageTree(path.join(release, name), path.join(root, name));
  }
  writeFileSync(path.join(root, '.env.platform.local'), 'PLATFORM_DB_NAME=vision_platform\nPLATFORM_S3_BUCKET=vision-media\n');
  mkdirSync(path.join(backup, 'objects'), { recursive: true });
  const database = Buffer.from('synthetic-database');
  const redis = Buffer.from('synthetic-redis');
  const info = bytes => ({ sizeBytes: bytes.length, sha256: createHash('sha256').update(bytes).digest('hex') });
  writeFileSync(path.join(backup, 'database.dump'), database);
  writeFileSync(path.join(backup, 'redis.rdb'), redis);
  writeFileSync(path.join(backup, 'manifest.json'), JSON.stringify({
    schemaVersion: 1, platform: 'vision-platform-local', createdAt: new Date().toISOString(), bucket: 'vision-media',
    database: { file: 'database.dump', format: 'pg_dump-custom', databaseName: 'vision_platform', ...info(database) },
    redis: { file: 'redis.rdb', format: 'redis-rdb', ...info(redis) },
    objects: { directory: 'objects', count: 0, totalBytes: 0, files: [] },
  }));
  const node = path.join(release, 'runtime', process.platform === 'win32' ? 'node.exe' : 'node');
  const entry = path.join(root, 'scripts', 'platform-local-rehearsal.mjs');
  console.log('Packaged scripts:', readdirSync(path.join(release, 'scripts')).join(', '));
  console.log('Copied scripts:', readdirSync(path.join(root, 'scripts')).join(', '));
  console.log('Entry exists:', existsSync(entry));
  const result = spawnSync(node, [entry, backup, '--prepare-only'], {
    cwd: root, encoding: 'utf8', windowsHide: true,
  });
  if (result.stdout) process.stdout.write(result.stdout);
  if (result.stderr) process.stderr.write(result.stderr);
  if (result.error || result.status !== 0 || !result.stdout.includes('Preparation-only test succeeded')) {
    throw new Error(`Windows package preparation failed: ${result.error?.message || `status ${result.status}`}`);
  }
  console.log('Packaged runtime successfully prepared a rehearsal with Unicode paths; no Docker commands executed.');
} finally {
  rmSync(scratch, { recursive: true, force: true });
}
