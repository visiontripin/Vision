// @ts-check
import { createPlatformPool } from './postgres.js';
import { createPlatformServer } from './server.js';
import { requirePlatformAuthSecret } from './auth-crypto.js';
import { getPlatformServerConfig } from './config.js';
import { createPlatformStorage } from './storage.js';
import { createPlatformRateLimiter } from './rate-limit.js';
import { DEFAULT_UPLOAD_BUDGET } from './upload-budget.js';
import { assertPlatformSchemaCurrent } from './migrations.js';

let pool;
let server;
let storage;
let rateLimiter;
try {
  const secret = requirePlatformAuthSecret();
  pool = createPlatformPool();
  await assertPlatformSchemaCurrent(pool);

  const { port, host, registrationEnabled, uploadsEnabled, maxUploadBytes } = getPlatformServerConfig();
  // Explicit local Compose opt-in. Its published ports must remain loopback-only.
  const localFamily = process.env.PLATFORM_LOCAL_FAMILY_MODE === '1';
  const publicCreators = localFamily && process.env.PLATFORM_PUBLIC_CREATORS === '1';
  const effectiveUploads = uploadsEnabled || localFamily;
  rateLimiter = createPlatformRateLimiter({ secret });
  await rateLimiter.ready();
  if (process.env.PLATFORM_S3_ENDPOINT) {
    storage = createPlatformStorage();
    await storage.ensureBucket();
  }
  if (effectiveUploads && !storage) throw new Error('Uploads cannot be enabled without configured private S3 storage.');
  server = createPlatformServer({
    pool, secret, registrationEnabled: registrationEnabled || publicCreators, publicCreators, uploadsEnabled: effectiveUploads, albumDraftsEnabled: localFamily, familyUiEnabled: localFamily, familyInvitationsEnabled: localFamily, pagesCorsEnabled: localFamily && process.env.PLATFORM_PAGES_CORS === '1', maxUploadBytes, globalUploadBudgetBytes: Number(process.env.PLATFORM_GLOBAL_UPLOAD_BUDGET_BYTES || DEFAULT_UPLOAD_BUDGET), storage, rateLimiter,
    metricsToken: process.env.PLATFORM_METRICS_TOKEN || undefined,
  });
  server.listen(port, host, () => {
    console.log(`Vision platform API listening on http://${host}:${port} (open registration ${registrationEnabled ? 'enabled' : 'disabled'}; local family ${localFamily ? 'enabled' : 'disabled'}).`);
  });

  let shuttingDown = false;
  const shutdown = () => {
    if (shuttingDown) return;
    shuttingDown = true;
    server.close(async () => {
      await Promise.all([pool.end(), storage?.close(), rateLimiter?.close()]);
      process.exitCode = 0;
    });
    setTimeout(() => {
      console.error('Platform API graceful shutdown timed out.');
      process.exitCode = 1;
    }, 10_000).unref();
  };
  process.once('SIGINT', shutdown);
  process.once('SIGTERM', shutdown);
} catch (error) {
  console.error('Platform API startup failed.', { errorName: error?.name, errorCode: error?.code, message: error?.message });
  await Promise.all([pool?.end(), storage?.close(), rateLimiter?.close()]);
  process.exitCode = 1;
}
