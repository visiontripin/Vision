import { execSync } from 'node:child_process';
import { mkdirSync } from 'node:fs';

mkdirSync('dist-server', { recursive: true });

execSync(
  'npx --yes esbuild services/api/src/start.js --bundle --platform=node --target=node22 --format=esm --outfile=dist-server/vision-server.mjs',
  { stdio: 'inherit' }
);

console.log('Server bundle created: dist-server/vision-server.cjs');
