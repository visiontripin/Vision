import fs from 'node:fs';
import path from 'node:path';

const isPkg = Boolean(process.pkg);
const baseDir = isPkg ? path.dirname(process.execPath) : process.cwd();
const logFile = path.join(baseDir, 'vision-server.log');

function writeLog(level, msg) {
  const line = `[${new Date().toISOString()}] [${level}] ${msg}\n`;
  try {
    fs.appendFileSync(logFile, line, 'utf8');
  } catch {
    // ignore file log errors
  }
  if (level === 'ERROR') {
    console.error(line.trimEnd());
  } else {
    console.log(line.trimEnd());
  }
}

writeLog('INFO', `Vision Audio Server starting...`);
writeLog('INFO', `Base directory: ${baseDir}`);
writeLog('INFO', `Requested host: ${process.env.HOST || '0.0.0.0'}, port: ${process.env.PORT || '4000'} (settings file may override port)`);

if (!process.env.HOST) process.env.HOST = '0.0.0.0';
if (isPkg && !process.env.VISION_MIGRATIONS_DIR) {
  process.env.VISION_MIGRATIONS_DIR = path.join(baseDir, 'migrations');
}

process.on('uncaughtException', (err) => {
  writeLog('ERROR', `Uncaught exception: ${err?.stack || err}`);
  setTimeout(() => process.exit(1), 15000);
});

process.on('unhandledRejection', (err) => {
  writeLog('ERROR', `Unhandled rejection: ${err instanceof Error ? err.stack : String(err)}`);
  setTimeout(() => process.exit(1), 15000);
});

try {
  await import('../services/api/src/start.js');
  writeLog('INFO', 'Server module loaded; wait for the server started message to confirm the listening address.');
} catch (err) {
  writeLog('ERROR', `Failed to start server: ${err?.stack || err}`);
  console.log('\nЗакроется через 15 секунд... (подробности в vision-server.log)');
  setTimeout(() => process.exit(1), 15000);
}
