// Isolated helper: fixed image decode/re-encode only, input/output over pipes.
import sharp from 'sharp';

const MAX_INPUT = 8 * 1024 * 1024;
const MAX_PIXELS = 16_000_000;
try {
  sharp.cache(false);
  sharp.concurrency(1);
  const chunks = [];
  let length = 0;
  for await (const chunk of process.stdin) {
    length += chunk.length;
    if (length > MAX_INPUT) throw new Error('input too large');
    chunks.push(chunk);
  }
  const input = Buffer.concat(chunks, length);
  const image = sharp(input, { failOn: 'warning', limitInputPixels: MAX_PIXELS, sequentialRead: true, animated: false });
  const metadata = await image.metadata();
  if (!['png', 'jpeg', 'webp'].includes(metadata.format) || !metadata.width || !metadata.height || metadata.width > 8192 || metadata.height > 8192 || metadata.width * metadata.height > MAX_PIXELS || (metadata.pages || 1) !== 1) throw new Error('unsupported image');
  const jpeg = await image.rotate().resize(1200, 1200, { fit: 'inside', withoutEnlargement: true }).jpeg({ quality: 82 }).toBuffer();
  if (!jpeg.length || jpeg.length > 2 * 1024 * 1024) throw new Error('output too large');
  process.stdout.write(jpeg);
} catch {
  process.exitCode = 1;
}
