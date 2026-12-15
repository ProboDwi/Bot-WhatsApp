import 'dotenv/config';
import { logger } from './src/utils/logger.js';
import { ensureTmpDir, startCleanupInterval } from './src/utils/tempFiles.js';
import { initDatabase } from './src/store/database.js';
import { startConnection } from './src/core/connection.js';

async function main() {
  logger.info('🚀 Bot WhatsApp Stiker Bersuara v1.0 mulai...');

  try {
    await ensureTmpDir();
    initDatabase();
    startCleanupInterval();
    await startConnection();
  } catch (err) {
    logger.fatal({ err }, 'Gagal memulai bot');
    process.exit(1);
  }
}

process.on('unhandledRejection', (reason) => {
  logger.error({ err: reason }, 'Unhandled Promise Rejection');
});

process.on('uncaughtException', (err) => {
  logger.fatal({ err }, 'Uncaught Exception - bot akan berhenti');
  process.exit(1);
});

process.on('SIGINT', () => {
  logger.info('SIGINT diterima, menghentikan bot...');
  process.exit(0);
});

process.on('SIGTERM', () => {
  logger.info('SIGTERM diterima, menghentikan bot...');
  process.exit(0);
});

main();
