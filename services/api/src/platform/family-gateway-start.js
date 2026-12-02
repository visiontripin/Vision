// @ts-check
// Explicit local-only gateway; an external TLS tunnel is a separate operation.
import { createFamilyPublicGateway } from './family-public-gateway.js';
const server = createFamilyPublicGateway();
server.listen(4402, '0.0.0.0', () => console.log('Family gateway running inside Docker; host port must remain loopback-only.'));
for (const signal of ['SIGINT', 'SIGTERM']) process.once(signal, () => {
  server.close(() => { process.exitCode = 0; });
  setTimeout(() => { process.exitCode = 1; }, 10000).unref();
});
