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

// A playlist pointing at an otherwise valid local audio file must not be
// interpreted as an upload: protocol restrictions alone allow file access.
test('FFmpeg refuses local file references in untrusted playlists', { skip: !ffmpegExists && 'FFmpeg unavailable; live CI covers this test.' }, async () => {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'vision-ffmpeg-local-test-'));
  try {
    const audio = path.join(directory, 'private.wav');
    const fixture = spawnSync('ffmpeg', ['-nostdin', '-v', 'error', '-f', 'lavfi', '-i', 'sine=frequency=440:duration=1', '-y', audio], { stdio: 'ignore' });
    assert.equal(fixture.status, 0, 'synthetic private fixture created');
    const input = path.join(directory, 'untrusted.m3u8');
    await writeFile(input, `#EXTM3U\n#EXT-X-TARGETDURATION:5\n#EXTINF:1,\n${audio}\n#EXT-X-ENDLIST\n`);
    await assert.rejects(transcodeAudioFile(input, { timeoutMs: 5000 }), e => e.code === 'ffmpeg_failed');
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test('supported audio containers still transcode with the demuxer allowlist', { skip: !ffmpegExists && 'FFmpeg unavailable; live CI covers this test.', timeout: 120_000 }, async () => {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'vision-ffmpeg-formats-'));
  const fixtures = [
    ['mp3', 'libmp3lame'], ['wav', 'pcm_s16le'], ['ogg', 'libopus'],
    ['flac', 'flac'], ['m4a', 'aac'], ['aac', 'aac'], ['webm', 'libopus'],
  ];
  try {
    for (const [extension, codec] of fixtures) {
      const input = path.join(directory, `fixture.${extension}`);
      const created = spawnSync('ffmpeg', ['-nostdin', '-v', 'error', '-f', 'lavfi', '-i', 'sine=frequency=440:duration=1', '-c:a', codec, '-y', input], { stdio: 'ignore' });
      assert.equal(created.status, 0, `create ${extension} fixture`);
      const output = await transcodeAudioFile(input, { timeoutMs: 15_000 });
      try {
        assert.deepEqual(output.variants.map(v => v.codec), ['opus', 'aac'], `${extension} output`);
      } finally {
        await output.cleanup();
      }
    }
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});
