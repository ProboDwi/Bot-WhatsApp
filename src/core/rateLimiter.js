// src/core/rateLimiter.js
// Rate limiter in-memory per pengguna: 5/menit dan 30/jam (konfigurabel)

import { config } from '../utils/config.js';

/** Map<jid, { perMin: number[], perHour: number[] }> berisi timestamp request */
const rateLimitMap = new Map();

/**
 * Cek apakah JID masih boleh melakukan request
 * @returns {{ allowed: boolean, reason?: string, waitSec?: number }}
 */
export function checkRateLimit(jid) {
  const record = getOrCreate(jid);
  const now = Date.now();

  // Bersihkan timestamp yang sudah kedaluwarsa
  record.perMin  = record.perMin.filter(ts => now - ts < 60_000);
  record.perHour = record.perHour.filter(ts => now - ts < 3_600_000);

  if (record.perMin.length >= config.rateLimitPerMin) {
    const oldest  = record.perMin[0];
    const waitSec = Math.ceil((oldest + 60_000 - now) / 1000);
    return { allowed: false, reason: 'per_min', waitSec };
  }

  if (record.perHour.length >= config.rateLimitPerHour) {
    const oldest  = record.perHour[0];
    const waitSec = Math.ceil((oldest + 3_600_000 - now) / 1000);
    return { allowed: false, reason: 'per_hour', waitSec };
  }

  return { allowed: true };
}

/** Catat 1 request untuk JID ini */
export function consumeRateLimit(jid) {
  const record = getOrCreate(jid);
  const now    = Date.now();
  record.perMin.push(now);
  record.perHour.push(now);
}

function getOrCreate(jid) {
  if (!rateLimitMap.has(jid)) {
    rateLimitMap.set(jid, { perMin: [], perHour: [] });
  }
  return rateLimitMap.get(jid);
}

// Bersihkan entri yang sudah tidak aktif setiap 5 menit (cegah memory leak)
setInterval(() => {
  const now = Date.now();
  for (const [jid, record] of rateLimitMap.entries()) {
    record.perMin  = record.perMin.filter(ts => now - ts < 60_000);
    record.perHour = record.perHour.filter(ts => now - ts < 3_600_000);
    if (record.perMin.length === 0 && record.perHour.length === 0) {
      rateLimitMap.delete(jid);
    }
  }
}, 5 * 60_000);
