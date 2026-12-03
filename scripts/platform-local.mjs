#!/usr/bin/env node
import { randomBytes } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { existsSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { runPlatformLocalDataCommand } from './platform-local-data.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ENV_FILE = path.join(ROOT, '.env.platform.local');
const COMPOSE_FILE = path.join(ROOT, 'compose.platform.local.yml');

function base64url(bytes) {
  return Buffer.from(bytes).toString('base64url');
}

/** Generate only URL-safe secrets so the local Compose URL needs no escaping. */
export function makeLocalEnvironment(random = randomBytes) {
  const dbPassword = base64url(random(32));
  const authSecret = base64url(random(48));
  const metricsToken = base64url(random(32));
  const redisPassword = base64url(random(32));
  const s3AccessKeyId = base64url(random(18));
  const s3SecretAccessKey = base64url(random(32));
  return [
    '# Local Vision v2 development secrets. Keep this file private and uncommitted.',
    'PLATFORM_DB_NAME=vision_platform',
    'PLATFORM_DB_USER=vision_platform',
    `PLATFORM_DB_PASSWORD=${dbPassword}`,
    `PLATFORM_AUTH_SECRET=${authSecret}`,
    `PLATFORM_METRICS_TOKEN=${metricsToken}`,
    `PLATFORM_REDIS_PASSWORD=${redisPassword}`,
    `PLATFORM_S3_ACCESS_KEY_ID=${s3AccessKeyId}`,
    `PLATFORM_S3_SECRET_ACCESS_KEY=${s3SecretAccessKey}`,
    'PLATFORM_S3_BUCKET=vision-media',
    'PLATFORM_S3_ENDPOINT=http://storage:9000',
    'PLATFORM_S3_PUBLIC_ENDPOINT=http://127.0.0.1:9001',
    '',
  ].join('\n');
}

export function createLocalEnvironmentFile(filePath = ENV_FILE, random = randomBytes) {
  if (existsSync(filePath)) return false;
  const contents = makeLocalEnvironment(random);
  try {
    writeFileSync(filePath, contents, { encoding: 'utf8', flag: 'wx', mode: 0o600 });
    return true;
  } catch (error) {
    if (error?.code === 'EEXIST') return false;
    throw error;
  }
}

function composePrefix() {
  if (!existsSync(ENV_FILE)) {
    console.error('Local secrets are missing. Run `npm run platform:local:init` first.');
    return null;
  }
  return ['compose', '--env-file', ENV_FILE, '-f', COMPOSE_FILE];
}

function runCompose(prefix, args, { family = false, pages = false, creators = false } = {}) {
  const result = spawnSync('docker', [...prefix, ...args], {
    cwd: ROOT,
    env: { ...process.env, PLATFORM_LOCAL_FAMILY_MODE: family ? '1' : '0', PLATFORM_PAGES_CORS: pages ? '1' : '0', PLATFORM_PUBLIC_CREATORS: creators ? '1' : '0' },
    stdio: 'inherit',
    windowsHide: true,
  });
  if (result.error) {
    console.error(`Could not run Docker Compose: ${result.error.message}`);
    console.error('Install Docker Desktop with the WSL2 backend, then reopen this terminal.');
    return false;
  }
  if (result.status !== 0) {
    console.error(`Docker Compose exited with status ${result.status ?? 'unknown'}.`);
    return false;
  }
  return true;
}

function help() {
  console.log(`Local-only Vision v2 development stack (not a public beta):

  npm run platform:local:init    Create ignored local secrets once
  npm run platform:local:up      Start Postgres, Redis, MinIO, migrate, API and worker
  node scripts/platform-local.mjs up-family  Experimental family mode on this computer only
  node scripts/platform-local.mjs up-family-gateway  Prepare listener-only Pages gateway (no tunnel)
  node scripts/platform-local.mjs up-public-creators  Experimental open registration and uploads (no tunnel)
  npm run platform:local:migrate Apply/check database migrations
  npm run platform:local:status  Show Compose service status
  npm run platform:local:logs    Follow API, worker and infrastructure logs
  npm run platform:local:backup  Quiesce writers; snapshot PostgreSQL, MinIO and Redis
  npm run platform:local:restore -- <dir> --confirm  Verify and restore a snapshot
  npm run platform:local:down    Stop containers; keep local data volumes

The API is published only on 127.0.0.1:4400; MinIO S3 is loopback-only on 127.0.0.1:9001.
Registration and uploads remain disabled. No LAN, firewall or router changes are made.
Backups contain private metadata, queue state and media; store them securely and outside Git.`);
}

async function main(command, args = []) {
  if (!command || command === 'help' || command === '--help' || command === '-h') {
    help();
    return;
  }
  if (command === 'init') {
    if (!createLocalEnvironmentFile()) {
      console.error('Refusing to overwrite .env.platform.local. Keep the existing secrets or remove the file yourself if you intend to replace them.');
      process.exitCode = 1;
      return;
    }
    console.log('Created .env.platform.local with random secrets. The file is ignored by Git; do not share it.');
    return;
  }

  if (command === 'backup' || command === 'restore') {
    await runPlatformLocalDataCommand(command, args);
    return;
  }

  const prefix = composePrefix();
  if (!prefix) {
    process.exitCode = 1;
    return;
  }

  if (command === 'up' || command === 'up-family' || command === 'up-family-gateway' || command === 'up-public-creators') {
    const family = command !== 'up';
    const pages = command === 'up-family-gateway' || command === 'up-public-creators';
    const creators = command === 'up-public-creators';
    // Ensure an earlier opt-in gateway cannot survive switching back to a local-only mode.
    if (!pages && !runCompose(prefix, ['--profile', 'family-gateway', 'stop', 'family-gateway'], { family, pages, creators })) { process.exitCode = 1; return; }
    const steps = [
      ['up', '-d', '--wait', 'database', 'redis', 'storage'],
      ['build', 'api'],
      ['run', '--rm', '--no-deps', 'api', 'node', 'services/api/src/platform/migrate.js'],
      ['up', '-d', 'api', 'worker'],
      ['ps'],
    ];
    for (const args of steps) {
      if (!runCompose(prefix, args, { family, pages, creators })) {
        process.exitCode = 1;
        return;
      }
    }
    if (pages && !runCompose(prefix, ['--profile', 'family-gateway', 'up', '-d', '--no-deps', 'family-gateway'], { family, pages, creators })) { process.exitCode = 1; return; }
    if (pages) console.log(creators ? 'Experimental open registration and creator uploads gateway on 127.0.0.1:4402; no tunnel has been started.' : 'Experimental restricted gateway on 127.0.0.1:4402; no public tunnel has been started.');
    if (family) console.log('Experimental family UI: http://127.0.0.1:4400/family (this computer only; no internet access).');
    console.log('Local API URL: http://127.0.0.1:4400/api/v2/health');
    console.log(creators ? 'Open registration and remote uploads enabled for this experimental stack; risks and abuse controls are not fully reviewed.' : family ? 'Invitation-only registration and uploads are enabled locally; public registration remains disabled.' : 'Local S3 endpoint (private MinIO): http://127.0.0.1:9001; registration/uploads remain disabled.');
    return;
  }

  if (command === 'family-invite') {
    // stdout contains only the new secret; caller must not write it to the log.
    const result = spawnSync('docker', [...prefix, 'exec', '-T', 'api', 'node', 'services/api/src/platform/family-invite-local.js'], { cwd: ROOT, encoding: 'utf8', windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 8192 });
    const code = String(result.stdout || '').trim();
    if (result.error || result.status !== 0 || !/^[A-Za-z0-9_-]{43}$/.test(code)) {
      console.error('Could not create an invitation. Start family mode and check API health.');
      process.exitCode = 1;
      return;
    }
    process.stdout.write(`${code}\n`);
    return;
  }

  if (command === 'migrate') {
    const steps = [
      ['up', '-d', '--wait', 'database'],
      ['build', 'api'],
      ['run', '--rm', '--no-deps', 'api', 'node', 'services/api/src/platform/migrate.js'],
    ];
    for (const args of steps) {
      if (!runCompose(prefix, args)) {
        process.exitCode = 1;
        return;
      }
    }
    return;
  }

  const commands = {
    status: ['ps'],
    logs: ['logs', '--tail=100', '--follow', 'api', 'worker', 'database', 'redis', 'storage'],
    down: ['--profile', 'family-gateway', 'down'],
  };
  if (!commands[command]) {
    console.error(`Unknown command: ${command}`);
    help();
    process.exitCode = 2;
    return;
  }
  if (command === 'down') {
    console.log('Stopping containers. The named PostgreSQL volume is retained.');
  }
  if (!runCompose(prefix, commands[command])) process.exitCode = 1;
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  main(process.argv[2], process.argv.slice(3)).catch((error) => {
    console.error(error?.message || 'Local platform command failed.');
    process.exitCode = 1;
  });
}
