// @ts-check
// Early validation only. A production upload additionally requires a hardened
// image decoder/re-encoder, quota reservation and private storage lifecycle.
import { PlatformAuthError } from './auth-crypto.js';

export const MAX_ALBUM_COVER_BYTES = 8 * 1024 * 1024;

/** @param {Uint8Array} bytes @param {unknown} declaredType */
export function inspectAlbumCover(bytes, declaredType) {
  if (!(bytes instanceof Uint8Array) || bytes.length < 12 || bytes.length > MAX_ALBUM_COVER_BYTES) {
    throw new PlatformAuthError('invalid_cover', 400, 'Cover must be between 12 bytes and 8 MiB.');
  }
  const b = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const png = b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
  const jpeg = b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff;
  const webp = b.toString('ascii', 0, 4) === 'RIFF' && b.toString('ascii', 8, 12) === 'WEBP';
  const detected = png ? 'image/png' : jpeg ? 'image/jpeg' : webp ? 'image/webp' : null;
  if (!detected || declaredType !== detected) throw new PlatformAuthError('invalid_cover', 400, 'Cover type does not match a supported PNG, JPEG or WebP signature.');
  return { contentType: detected, sizeBytes: bytes.length };
}
