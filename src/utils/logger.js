// src/utils/logger.js
// Logger terpusat berbasis pino — tidak mencatat konten media atau isi chat

import pino from 'pino';

const isDev = process.env.NODE_ENV !== 'production';

export const logger = pino({
  level: isDev ? 'debug' : 'info',
  transport: isDev
    ? {
        target: 'pino-pretty',
        options: {
          colorize: true,
          translateTime: 'SYS:HH:MM:ss',
          ignore: 'pid,hostname',
        },
      }
    : undefined,
  // Jangan pernah log nomor telepon lengkap
  serializers: {
    sender: maskJid,
    chat:   maskJid,
    jid:    maskJid,
  },
});

/** Sensor sebagian nomor telepon untuk privasi */
function maskJid(jid) {
  if (!jid || typeof jid !== 'string') return jid;
  // Tampilkan 5 karakter awal dan 2 terakhir: 62812***89
  if (jid.length > 10) {
    return jid.substring(0, 5) + '***' + jid.slice(-2);
  }
  return '***';
}

export function childLogger(meta) {
  return logger.child(meta);
}
