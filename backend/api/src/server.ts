import { createApp } from './app.js';
import { getConfig } from './config/env.js';
import { logger } from './utils/logger.js';
import { closePool } from './db/pool.js';

// Load local .env file if available (Node.js 20.6+)
if (typeof process.loadEnvFile === 'function') {
  try {
    process.loadEnvFile();
  } catch {
    // If .env is not present, use process.env defaults
  }
}

const config = getConfig();
const app = createApp();

const server = app.listen(config.PORT, () => {
  logger.info(`SAVELIX Central API server listening on port ${config.PORT}`, {
    env: config.NODE_ENV,
    port: config.PORT,
    version: config.API_VERSION
  });
});

async function gracefulShutdown(signal: string) {
  logger.info(`Received ${signal}. Starting graceful shutdown...`);
  server.close(async () => {
    logger.info('HTTP server closed.');
    try {
      await closePool();
      logger.info('Database pool closed.');
      process.exit(0);
    } catch (err) {
      logger.error('Error closing database pool during shutdown', err);
      process.exit(1);
    }
  });

  // Force close if graceful shutdown takes too long (10s)
  setTimeout(() => {
    logger.error('Forced shutdown due to timeout.');
    process.exit(1);
  }, 10000);
}

process.on('SIGTERM', () => gracefulShutdown('SIGTERM'));
process.on('SIGINT', () => gracefulShutdown('SIGINT'));

