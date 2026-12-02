#!/usr/bin/env node
// Isolated, local-only restore rehearsal. Never run docker compose against the
// operator's project: all mutating calls use a fresh, explicit project name.
import { randomBytes } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { verifyPlatformBackup } from './platform-local-data.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

// Copy explicitly rather than using recursive cpSync: exercise the same code
// with Unicode paths in Windows CI. Never follow links from the package tree.
export function copyPackageTree(source, destination) {
  const stat = lstatSync(source);
  if (stat.isSymbolicLink()) throw new Error('Package contains a symbolic link; refusing to copy.');
  if (stat.isDirectory()) {
    mkdirSync(destination, { recursive: true });
    for (const entry of readdirSync(source)) copyPackageTree(path.join(source, entry), path.join(destination, entry));
  } else if (stat.isFile()) {
    mkdirSync(path.dirname(destination), { recursive: true });
    copyFileSync(source, destination);
  } else throw new Error('Package contains an unsupported filesystem entry.');
}

export function isolatedCompose(text, image) {
  if (!/^vision-rehearsal-[a-f0-9]{24}:test$/.test(image)) throw new Error('Invalid rehearsal image name.');
  // Windows checkout archives can contain CRLF, while Compose accepts LF.
  let result = text.replace(/\r\n/g, '\n');
  for (const port of ['9001:9000', '4400:4400', '4402:4402']) {
    const block = `    ports:\n      - "127.0.0.1:${port}"\n`;
    if (result.split(block).length !== 2) throw new Error(`Expected exactly one known ${port} mapping; refusing rehearsal.`);
    result = result.replace(block, '');
  }
  // Fail closed if new host port mappings are added to the baseline compose file.
  if (/^\s*ports\s*:/m.test(result)) throw new Error('Unexpected port mapping in Compose; refusing rehearsal.');
  if ((result.match(/vision-platform-local:dev/g) || []).length !== 3) throw new Error('Unexpected platform image configuration.');
  const endpoint = 'PLATFORM_S3_PUBLIC_ENDPOINT: http://127.0.0.1:9001';
  if (result.split(endpoint).length !== 2) throw new Error('Unexpected storage endpoint; refusing rehearsal.');
  return result.replace(endpoint, 'PLATFORM_S3_PUBLIC_ENDPOINT: http://storage:9000').replaceAll('vision-platform-local:dev', image);
}

function run(program, args, cwd, env) {
  const result = spawnSync(program, args, { cwd, env, stdio: 'inherit', windowsHide: true });
  if (result.error) throw new Error(`Cannot start ${program}: ${result.error.message}`);
  if (result.status !== 0) throw new Error(`${program} exited with status ${result.status ?? 'unknown'}`);
}

export async function rehearsal(backupPath, { prepareOnly = false, syntheticStorage = false } = {}) {
  const sourceEnv = path.join(ROOT, '.env.platform.local');
  if (!existsSync(sourceEnv)) throw new Error('Local settings are missing. Run the local stack first.');
  if (!backupPath || !path.isAbsolute(backupPath)) throw new Error('Select an absolute backup folder path.');
  const envText = readFileSync(sourceEnv, 'utf8');
  const readSetting = (name, fallback) => envText.match(new RegExp(`^${name}=([^\\r\\n]+)$`, 'm'))?.[1] || fallback;
  const bucket = readSetting('PLATFORM_S3_BUCKET', 'vision-media');
  const databaseName = readSetting('PLATFORM_DB_NAME', 'vision_platform');
  const manifest = await verifyPlatformBackup(backupPath, bucket, databaseName);
  console.log(`Backup hashes verified; ${manifest.objects.count} object(s). Preparing isolated rehearsal.`);

  console.log('Preparation: creating an isolated temporary workspace.');
  const id = randomBytes(12).toString('hex');
  const project = `visionrehearsal${id}`;
  const image = `vision-rehearsal-${id}:test`;
  const temp = mkdtempSync(path.join(os.tmpdir(), 'vision-v2-rehearsal-'));
  const env = { ...process.env, COMPOSE_PROJECT_NAME: project, PLATFORM_LOCAL_FAMILY_MODE: '0', PLATFORM_PAGES_CORS: '0' };
  const composeArgs = ['compose', '--project-name', project, '--env-file', path.join(temp, '.env.platform.local'), '-f', path.join(temp, 'compose.platform.local.yml')];
  let dockerAttempted = false;
  let cleanupOk = false;
  try {
    console.log('Preparation: copying configuration files.');
    for (const name of ['package.json', 'package-lock.json', 'Dockerfile.platform', '.env.platform.local']) {
      console.log(`Preparation: copying ${name}.`);
      copyPackageTree(path.join(ROOT, name), path.join(temp, name));
    }
    // GitHub artifact archives omit dotfiles; packaged builds provide this
    // template with a visible name instead. A checkout uses its .dockerignore.
    const ignoreTemplate = path.join(ROOT, 'dockerignore.template');
    const ignoreFile = existsSync(ignoreTemplate) ? ignoreTemplate : path.join(ROOT, '.dockerignore');
    if (!existsSync(ignoreFile)) throw new Error('Docker ignore template is missing; extract the entire package.');
    console.log('Preparation: copying Docker ignore template.');
    copyPackageTree(ignoreFile, path.join(temp, '.dockerignore'));
    console.log('Preparation: copying scripts.');
    copyPackageTree(path.join(ROOT, 'scripts'), path.join(temp, 'scripts'));
    console.log('Preparation: copying API source.');
    copyPackageTree(path.join(ROOT, 'services', 'api', 'src'), path.join(temp, 'services', 'api', 'src'));
    console.log('Preparation: validating isolated Compose configuration.');
    writeFileSync(path.join(temp, 'compose.platform.local.yml'), isolatedCompose(readFileSync(path.join(ROOT, 'compose.platform.local.yml'), 'utf8'), image));
    if (prepareOnly) {
      console.log('Preparation-only test succeeded; no Docker commands were executed.');
      return;
    }
    const script = path.join(temp, 'scripts', 'platform-local.mjs');
    console.log(`Isolated Docker project: ${project}. No host ports will be published.`);
    dockerAttempted = true;
    run(process.execPath, [script, 'up'], temp, env);
    run(process.execPath, [script, 'restore', backupPath, '--confirm'], temp, env);
    run(process.execPath, [script, 'up'], temp, env);
    let expectedManifest = manifest;
    if (syntheticStorage) {
      // Added only to the fresh isolated project, never the original server or backup.
      const key = 'media/12345678-1234-4234-8234-123456789012/22345678-1234-4234-8234-123456789012/32345678-1234-4234-8234-123456789012';
      if (manifest.objects.files.some(object => object.key === key)) throw new Error('Synthetic fixture key already exists in the source; refusing to overwrite.');
      const audioScript = readFileSync(path.join(temp, 'scripts', 'platform-rehearsal-audio.mjs'), 'utf8');
      const fixtureCommand = phase => run('docker', [...composeArgs, 'exec', '-T', '-e', 'VISION_REHEARSAL_FIXTURE=isolated-only', 'api', 'node', '--input-type=module', '-e', audioScript, phase], temp, env);
      console.log('Adding synthetic audio and database record to isolated project only.');
      fixtureCommand('seed');
      console.log('Adding synthetic storage fixture to isolated project only.');
      run('docker', [...composeArgs, 'exec', '-T', 'storage', 'sh', '-ec', `printf "vision isolated fixture" | mc pipe "local/$1/$2"`, 'sh', bucket, key], temp, env);
      const fixtureBackup = path.join(temp, 'synthetic-fixture-backup');
      run(process.execPath, [script, 'backup', fixtureBackup], temp, env);
      expectedManifest = await verifyPlatformBackup(fixtureBackup, bucket, databaseName);
      if (!expectedManifest.objects.files.some(object => object.key === key)) throw new Error('Synthetic fixture missing from backup.');
      run(process.execPath, [script, 'restore', fixtureBackup, '--confirm'], temp, env);
      run(process.execPath, [script, 'up'], temp, env);
      fixtureCommand('verify');
    }
    console.log('Comparing restored storage contents with the source backup...');
    const verificationBackup = path.join(temp, 'verification-backup');
    run(process.execPath, [script, 'backup', verificationBackup], temp, env);
    const restored = await verifyPlatformBackup(verificationBackup, bucket, databaseName);
    const normalize = objects => objects.files.map(({ key, sizeBytes, sha256 }) => ({ key, sizeBytes, sha256 })).sort((a, b) => a.key.localeCompare(b.key));
    if (JSON.stringify(normalize(restored.objects)) !== JSON.stringify(normalize(expectedManifest.objects))) {
      throw new Error('Restored storage objects do not match the original backup.');
    }
    console.log(`Restored storage verified: ${restored.objects.count} object(s) match source keys, sizes and hashes.`);
    const health = "fetch('http://127.0.0.1:4400/api/v2/health').then(async r=>{let j=await r.json();console.log('Restored isolated API health:',JSON.stringify(j));if(!r.ok||!j.ok||!j.schemaReady||!j.rateLimitReady)process.exitCode=1}).catch(e=>{console.error(e.message);process.exitCode=1})";
    run('docker', [...composeArgs, 'exec', '-T', 'api', 'node', '-e', health], temp, env);
    const counts = 'SELECT (SELECT count(*) FROM tracks) AS tracks, (SELECT count(*) FROM media_objects) AS media_objects, (SELECT count(*) FROM upload_intents) AS upload_intents;';
    run('docker', [...composeArgs, 'exec', '-T', 'database', 'sh', '-ec', 'psql --no-password --username="$POSTGRES_USER" --dbname="$POSTGRES_DB" -c "$1"', 'sh', counts], temp, env);
    console.log('Isolated restore and health check completed. Review the counts above; this does not prove playback or public readiness.');
  } finally {
    if (dockerAttempted) {
      try {
        console.log(`Removing only isolated project ${project} and its temporary volumes...`);
        run('docker', [...composeArgs, 'down', '--volumes', '--remove-orphans'], temp, env);
        cleanupOk = true;
        const inspect = spawnSync('docker', ['image', 'inspect', image], { cwd: temp, env, stdio: 'ignore', windowsHide: true });
        if (inspect.status === 0) {
          const removal = spawnSync('docker', ['image', 'rm', image], { cwd: temp, env, stdio: 'inherit', windowsHide: true });
          if (removal.error || removal.status !== 0) console.warn(`Could not remove temporary image tag ${image}.`);
        }
      } catch (error) {
        console.error(`Isolated cleanup failed: ${error.message}. Keep the temporary folder for cleanup: ${temp}.`);
      }
    } else cleanupOk = true;
    if (cleanupOk) rmSync(temp, { recursive: true, force: true });
  }
  if (!cleanupOk) throw new Error('Rehearsal finished but temporary Docker resources could not be removed.');
  console.log('Isolated resources removed. Original project and backup were not restored or deleted.');
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  const args = process.argv.slice(2);
  if (args.length < 1 || args.length > 2 || (args[1] && !['--prepare-only', '--synthetic-storage'].includes(args[1]))) {
    console.error('Usage: platform-local-rehearsal.mjs <backup-directory> [--prepare-only|--synthetic-storage]');
    process.exitCode = 2;
  } else {
    rehearsal(args[0], { prepareOnly: args[1] === '--prepare-only', syntheticStorage: args[1] === '--synthetic-storage' }).catch(error => { console.error(`Rehearsal failed: ${error.message}`); process.exitCode = 1; });
  }
}
