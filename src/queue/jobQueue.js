// src/queue/jobQueue.js
// Antrean job dengan konkurensi terbatas menggunakan p-queue

import PQueue from 'p-queue';
import { config } from '../utils/config.js';
import { logger } from '../utils/logger.js';

const queue = new PQueue({
  concurrency: config.queueConcurrency,
  timeout: config.jobTimeoutSec * 1000,
  throwOnTimeout: true,
});

// Antrean khusus unduhan video (timeout lebih panjang: 120 detik)
const downloadQueue = new PQueue({
  concurrency: config.queueConcurrency,
  timeout: Math.max(config.jobTimeoutSec, 120) * 1000,
  throwOnTimeout: true,
});

queue.on('active', () => {
  logger.debug({ size: queue.size, pending: queue.pending }, 'Job mulai diproses');
});

queue.on('error', (err) => {
  logger.error({ err }, 'Error pada antrean job');
});

downloadQueue.on('error', (err) => {
  logger.error({ err }, 'Error pada antrean unduhan');
});

/** Helper internal untuk menjalankan task di antrean tertentu */
function runInQueue(targetQueue, jobFn, jobId, timeoutSec) {
  return targetQueue.add(async () => {
    logger.debug({ jobId }, 'Job mulai dari antrean');
    return jobFn();
  }).catch(err => {
    if (err?.name === 'TimeoutError' || err?.message?.includes('timeout')) {
      logger.error({ jobId, timeoutSec }, 'Job timeout');
      throw new Error('Job timeout');
    }
    throw err;
  });
}

/**
 * Tambahkan job ke antrean
 * @param {Function} jobFn - Fungsi async yang menjalankan job
 * @param {object}   opts  - { jobId?: string }
 * @returns {Promise}
 */
export function enqueueJob(jobFn, opts = {}) {
  const { jobId = 'unknown' } = opts;
  return runInQueue(queue, jobFn, jobId, config.jobTimeoutSec);
}

/**
 * Tambahkan job unduhan video (timeout lebih panjang)
 * @param {Function} jobFn - Fungsi async yang menjalankan unduhan
 * @param {object}   opts  - { jobId?: string }
 * @returns {Promise}
 */
export function enqueueDownloadJob(jobFn, opts = {}) {
  const { jobId = 'unknown' } = opts;
  return runInQueue(downloadQueue, jobFn, jobId, Math.max(config.jobTimeoutSec, 120));
}

/**
 * Statistik antrean saat ini
 */
export function getQueueStats() {
  return {
    size:        queue.size,     // Menunggu di antrean
    pending:     queue.pending,  // Sedang diproses
    concurrency: queue.concurrency,
  };
}

/** Tunggu sampai semua job selesai (berguna saat shutdown) */
export function waitForIdle() {
  return queue.onIdle();
}
