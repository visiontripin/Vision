// @ts-check
// Trusted operator command invoked inside the loopback-only local Compose API.
// The sole stdout line is a secret for the Windows manager; never log it.
import { createPlatformPool } from './postgres.js';
import { assertPlatformSchemaCurrent } from './migrations.js';
import { createFamilyRegistrationInvitation } from './family-registration.js';

if (process.env.PLATFORM_LOCAL_FAMILY_MODE !== '1') {
  console.error('Family mode is not enabled in this API container.');
  process.exitCode = 1;
} else {
  const pool = createPlatformPool();
  try {
    await assertPlatformSchemaCurrent(pool);
    const invite = await createFamilyRegistrationInvitation(pool, { storageLimitBytes: 20 * 1024 ** 3, monthlyUploadLimit: 200, expiresInHours: 72 });
    process.stdout.write(`${invite.code}\n`);
  } catch {
    // Do not print connection strings, invitation codes or DB errors.
    console.error('Could not create an invitation. Check server health and schema.');
    process.exitCode = 1;
  } finally { await pool.end(); }
}
