// src/utils/tempFiles.js
// Manajemen file sementara — semua file di /tmp dibersihkan setelah job selesai

import fs from 'fs/promises';
import path from 'path';
import crypto from 'crypto';
import { config } from './config.js';
import { logger } from './logger.js';

/** Buat direktori tmp jika belum ada */
export async function ensureTmpDir() {
  await fs.mkdir(config.tmpDir, { recursive: true });
  await fs.mkdir(config.dataDir, { recursive: true });
  logger.info({ tmpDir: config.tmpDir }, 'Direktori temp siap');
}

/** Buat path file sementara unik dengan ekstensi tertentu */
export function createTempPath(ext) {
  const name = crypto.randomUUID();
  return path.join(config.tmpDir, `${name}.${ext}`);
}

/**
 * Hapus satu atau beberapa file sementara
 * Gagal diam-diam (tidak lempar error jika file sudah tidak ada)
 */
export async function cleanupFiles(...filePaths) {
  const toDelete = filePaths.flat().filter(Boolean);
  await Promise.allSettled(
    toDelete.map(fp =>
      fs.unlink(fp).catch(() => {
        // File mungkin sudah dihapus atau tidak pernah dibuat — abaikan
      })
    )
  );
}

/**
 * Hapus file tmp yang lebih tua dari maxAgeMs
 * Dipanggil secara periodik sebagai safety net
 */
export async function cleanupOldFiles(maxAgeMs = 15 * 60 * 1000) {
  try {
    const files = await fs.readdir(config.tmpDir);
    const now = Date.now();
    let deleted = 0;

    for (const file of files) {
      const fp = path.join(config.tmpDir, file);
      try {
        const stat = await fs.stat(fp);
        if (now - stat.mtimeMs > maxAgeMs) {
          await fs.unlink(fp);
          deleted++;
        }
      } catch {
        // Abaikan file yang tidak bisa diakses
      }
    }

    if (deleted > 0) {
      logger.debug({ deleted }, 'File tmp lama dihapus');
    }
  } catch (err) {
    logger.warn({ err }, 'Gagal membersihkan file tmp lama');
  }
}

/** Mulai interval pembersihan otomatis setiap 10 menit */
export function startCleanupInterval() {
  setInterval(() => cleanupOldFiles(), 10 * 60 * 1000);
  logger.info('Interval pembersihan file tmp dimulai (setiap 10 menit)');
}
