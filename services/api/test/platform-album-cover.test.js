import { test } from 'node:test';
import assert from 'node:assert/strict';
import { inspectAlbumCover, MAX_ALBUM_COVER_BYTES } from '../src/platform/album-cover.js';

// Signatures only: these fixtures are not valid decoded images.
test('recognizes matching PNG, JPEG and WebP headers', () => {
  for (const [bytes, type] of [
    [Buffer.from([0x89,0x50,0x4e,0x47,0x0d,0x0a,0x1a,0x0a,0,0,0,0]), 'image/png'],
    [Buffer.from([0xff,0xd8,0xff,0,0,0,0,0,0,0,0,0]), 'image/jpeg'],
    [Buffer.from('RIFF0000WEBP'), 'image/webp'],
  ]) assert.deepEqual(inspectAlbumCover(bytes, type), { contentType: type, sizeBytes: bytes.length });
});

test('rejects missing, short, excessive and mismatched cover data', () => {
  const png = Buffer.from([0x89,0x50,0x4e,0x47,0x0d,0x0a,0x1a,0x0a,0,0,0,0]);
  for (const [bytes, type] of [[Buffer.alloc(0), 'image/png'], [Buffer.alloc(MAX_ALBUM_COVER_BYTES + 1), 'image/png'], [png, 'image/jpeg'], [Buffer.from('<svg></svg>!'), 'image/svg+xml'], [png, undefined]]) {
    assert.throws(() => inspectAlbumCover(bytes, type), error => error.code === 'invalid_cover' && error.status === 400);
  }
});
