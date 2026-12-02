import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createServer } from 'node:http';
import { mkdtemp, writeFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { ffmpegEnvironment, transcodeAudioFile } from '../src/platform/transcode.js';

test('FFmpeg receives a minimal environment without application secrets', () => {
  const env = ffmpegEnvironment({ PATH: '/usr/bin', PLATFORM_AUTH_SECRET: 'do-not-inherit', PLATFORM_DATABASE_URL: 'postgres://secret' });
  assert.equal(env.PATH, '/usr/bin');
  assert.equal(env.PLATFORM_AUTH_SECRET, undefined);
  assert.equal(env.PLATFORM_DATABASE_URL, undefined);
});

const ffmpegExists = spawnSync('ffmpeg', ['-version'], { stdio: 'ignore' }).status === 0;
test('FFmpeg refuses network references embedded in an untrusted playlist', { skip: !ffmpegExists && 'FFmpeg unavailable; live CI covers this test.' }, async () => {
  let requests = 0;
  const server = createServer((_req, res) => { requests++; res.writeHead(200); res.end('fixture'); });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const directory = await mkdtemp(path.join(os.tmpdir(), 'vision-ffmpeg-test-'));
  try {
    const input = path.join(directory, 'untrusted.m3u8');
    await writeFile(input, `#EXTM3U\n#EXT-X-TARGETDURATION:5\n#EXTINF:5,\nhttp://127.0.0.1:${server.address().port}/private\n#EXT-X-ENDLIST\n`);
    await assert.rejects(transcodeAudioFile(input, { timeoutMs: 5000 }), e => e.code === 'ffmpeg_failed');
    assert.equal(requests, 0, 'FFmpeg must not fetch network targets referenced by the file');
  } finally {
    await new Promise(resolve => server.close(resolve));
    await rm(directory, { recursive: true, force: true });
  }
});
