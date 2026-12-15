// src/utils/config.js
// Konfigurasi terpusat — semua nilai bersumber dari env vars dengan fallback aman

export const config = {
  cmdPrefix:          process.env.CMD_PREFIX             || '.',
  admins:             (process.env.ADMINS || '').split(',').map(a => a.trim()).filter(Boolean),
  maxFileMb:          parseInt(process.env.MAX_FILE_MB          || '10',  10),
  maxDownloadMb:      parseInt(process.env.MAX_DOWNLOAD_MB      || '50',  10),
  maxAudioSeconds:    parseInt(process.env.MAX_AUDIO_SECONDS    || '5',   10),
  rateLimitPerMin:    parseInt(process.env.RATE_LIMIT_PER_MIN   || '5',   10),
  rateLimitPerHour:   parseInt(process.env.RATE_LIMIT_PER_HOUR  || '30',  10),
  queueConcurrency:   parseInt(process.env.QUEUE_CONCURRENCY    || '2',   10),
  jobTimeoutSec:      parseInt(process.env.JOB_TIMEOUT_SEC      || '30',  10),
  sessionAudioWaitSec:parseInt(process.env.SESSION_AUDIO_WAIT_SEC || '60', 10),
  packName:           process.env.PACK_NAME   || 'Stiker Bersuara',
  publisher:          process.env.PUBLISHER   || '@bot',
  dataDir:            process.env.DATA_DIR    || './data',
  tmpDir:             process.env.TMP_DIR     || './tmp',
  nodeEnv:            process.env.NODE_ENV    || 'development',
};

// Validasi konfigurasi kritis
if (config.admins.length === 0) {
  console.warn('[config] PERINGATAN: ADMINS tidak diisi. Perintah admin tidak akan bisa dipakai.');
}
