// src/commands/admin.js
// Perintah admin: .block, .unblock, .stats
// Hanya bisa dipakai oleh nomor di ADMINS env

import { config }        from '../utils/config.js';
import { reply }         from '../utils/reply.js';
import { logger }        from '../utils/logger.js';
import { maskJid }       from '../core/commandParser.js';
import {
  blockUser,
  unblockUser,
  getStats,
  getBlockedUsers,
} from '../store/database.js';
import { getQueueStats } from '../queue/jobQueue.js';

/** Normalisasi JID/nomor menjadi nomor bersih tanpa @domain dan tanpa :device */
function stripJid(jid) {
  if (!jid || typeof jid !== 'string') return '';
  return jid.split('@')[0].split(':')[0];
}

/** Cek apakah pengirim adalah admin (mendukung format @s.whatsapp.net maupun @lid) */
export async function isAdmin(sock, msg, senderJid) {
  const candidates = new Set();
  if (senderJid) candidates.add(senderJid);
  if (msg?.key?.participantAlt) candidates.add(msg.key.participantAlt);
  if (msg?.key?.remoteJidAlt) candidates.add(msg.key.remoteJidAlt);

  if (senderJid?.endsWith('@lid') && sock?.signalRepository?.lidMapping?.getPNForLID) {
    try {
      const pnJid = await sock.signalRepository.lidMapping.getPNForLID(senderJid);
      if (pnJid) candidates.add(pnJid);
    } catch {}
  }

  if (candidates.size === 0) return false;

  return config.admins.some(admin => {
    const adminNum = stripJid(admin);
    for (const cand of candidates) {
      if (cand === admin || stripJid(cand) === adminNum) {
        return true;
      }
    }
    return false;
  });
}

export async function handleAdminCommand(sock, msg, command, args, { senderJid }) {
  // Diam-diam abaikan jika bukan admin
  if (!(await isAdmin(sock, msg, senderJid))) {
    logger.warn({ command, sender: maskJid(senderJid) }, 'Perintah admin diabaikan: bukan ADMINS');
    return;
  }

  switch (command) {
    case 'block':
      await handleBlock(sock, msg, args, senderJid);
      break;

    case 'unblock':
      await handleUnblock(sock, msg, args);
      break;

    case 'stats':
      await handleStats(sock, msg);
      break;
  }
}

// ─── Sub-handlers ─────────────────────────────────────────────────────────────

async function handleBlock(sock, msg, args, adminJid) {
  if (!args[0]) {
    await reply(sock, msg,
      `❌ Format salah.\nGunakan: \`.block <nomor>\`\nContoh: \`.block 628123456789\``
    );
    return;
  }

  const targetJid = normalizeJid(args[0]);
  blockUser(targetJid, adminJid);
  logger.info({ target: targetJid, admin: adminJid }, 'Pengguna diblokir');
  await reply(sock, msg, `✅ Nomor *${args[0]}* telah diblokir.`);
}

async function handleUnblock(sock, msg, args) {
  if (!args[0]) {
    await reply(sock, msg,
      `❌ Format salah.\nGunakan: \`.unblock <nomor>\`\nContoh: \`.unblock 628123456789\``
    );
    return;
  }

  const targetJid = normalizeJid(args[0]);
  const removed   = unblockUser(targetJid);

  if (removed) {
    logger.info({ target: targetJid }, 'Pengguna dibuka blokirnya');
    await reply(sock, msg, `✅ Nomor *${args[0]}* telah dibuka blokirnya.`);
  } else {
    await reply(sock, msg, `ℹ️ Nomor *${args[0]}* tidak ada di daftar blokir.`);
  }
}

async function handleStats(sock, msg) {
  const db     = getStats();
  const q      = getQueueStats();
  const blocked = getBlockedUsers();
  const uptime = formatUptime(process.uptime());

  const totalJobs   = db?.total_jobs  || 0;
  const failedJobs  = db?.failed_jobs || 0;
  const successRate = totalJobs > 0
    ? ((totalJobs - failedJobs) / totalJobs * 100).toFixed(1)
    : '100.0';

  await reply(sock, msg,
    `📊 *Statistik Bot*\n\n` +
    `⏱️ Uptime         : ${uptime}\n` +
    `📋 Total job      : ${totalJobs}\n` +
    `✅ Berhasil       : ${totalJobs - failedJobs}\n` +
    `❌ Gagal          : ${failedJobs}\n` +
    `📈 Tingkat sukses : ${successRate}%\n` +
    `📊 Antrean aktif  : ${q.pending} diproses · ${q.size} menunggu\n` +
    `🚫 Diblokir       : ${blocked.length} pengguna\n` +
    `💾 Memori         : ${Math.round(process.memoryUsage().rss / 1024 / 1024)} MB`
  );
}

// ─── Helper ───────────────────────────────────────────────────────────────────

/** Normalisasi nomor telepon ke format JID WhatsApp */
function normalizeJid(input) {
  // Hapus karakter non-angka kecuali @
  const clean = input.replace(/[^0-9@.]/g, '');
  if (clean.includes('@')) return clean;
  return `${clean}@s.whatsapp.net`;
}

function formatUptime(seconds) {
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = Math.floor(seconds % 60);
  const parts = [];
  if (h > 0) parts.push(`${h}j`);
  if (m > 0) parts.push(`${m}m`);
  parts.push(`${s}d`);
  return parts.join(' ');
}
