// src/commands/saluran.js
// Perintah admin untuk mengatur dan mengirim stiker bersuara ke Saluran WhatsApp (@newsletter)
//   .setsaluran <link/id> : simpan saluran tujuan
//   .kirims / .ssaluran   : kirim stiker (reply stiker) atau video (+ teks opsional) ke saluran

import crypto from 'crypto';
import { isAdmin } from './admin.js';
import { findVideoTargetMsg, enqueueVideoSoundStickerJob } from './ss.js';
import { getQuotedMessage, maskJid } from '../core/commandParser.js';
import { getSetting, setSetting, incrementJobCount, incrementFailCount } from '../store/database.js';
import { forwardSoundStickerToJid } from '../services/stickerSender.js';
import { enqueueJob } from '../queue/jobQueue.js';
import { reply } from '../utils/reply.js';
import { logger } from '../utils/logger.js';
import { config } from '../utils/config.js';

const SETTING_CHANNEL_JID  = 'channel_jid';
const SETTING_CHANNEL_NAME = 'channel_name';

/** Ekstrak kode invite dari URL https://whatsapp.com/channel/XXXX atau JID @newsletter */
function parseChannelInput(raw) {
  const input = String(raw || '').trim();
  if (!input) return null;

  if (input.endsWith('@newsletter')) {
    return { type: 'jid', value: input };
  }

  const urlMatch = input.match(/whatsapp\.com\/channel\/([A-Za-z0-9_-]+)/i);
  if (urlMatch?.[1]) {
    return { type: 'invite', value: urlMatch[1] };
  }

  if (/^[A-Za-z0-9_-]{10,}$/.test(input)) {
    return { type: 'invite', value: input };
  }

  return null;
}

/** Cek apakah pesan berisi stiker (biasa atau sound sticker) */
function isStickerMessage(msg) {
  const m = msg?.message;
  if (!m) return false;
  return Boolean(m.stickerMessage || m.audioStickerMessage?.message?.stickerMessage);
}

/** Handler .setsaluran */
export async function handleSetSaluranCommand(sock, msg, args, { senderJid }) {
  if (!(await isAdmin(sock, msg, senderJid))) {
    logger.warn({ command: 'setsaluran', sender: maskJid(senderJid) }, 'Perintah admin diabaikan: bukan ADMINS');
    return;
  }

  const p = config.cmdPrefix;
  const currentJid  = getSetting(SETTING_CHANNEL_JID);
  const currentName = getSetting(SETTING_CHANNEL_NAME);

  if (!args[0]) {
    if (currentJid) {
      await reply(sock, msg,
        `📢 *Saluran Aktif:*\n` +
        `• Nama : ${currentName || '-'}\n` +
        `• ID   : \`${currentJid}\`\n\n` +
        `Gunakan \`${p}setsaluran <link saluran>\` untuk mengganti,\n` +
        `atau \`${p}setsaluran hapus\` untuk menghapus.`
      );
    } else {
      await reply(sock, msg,
        `📢 Belum ada saluran yang diatur.\n\n` +
        `Cara atur:\n` +
        `\`${p}setsaluran https://whatsapp.com/channel/KODE\`\n\n` +
        `⚠️ Pastikan nomor bot sudah menjadi *Owner/Admin* di saluran tersebut.`
      );
    }
    return;
  }

  if (['hapus', 'reset', 'off'].includes(args[0].toLowerCase())) {
    setSetting(SETTING_CHANNEL_JID, null);
    setSetting(SETTING_CHANNEL_NAME, null);
    await reply(sock, msg, '✅ Pengaturan saluran tujuan telah dihapus.');
    return;
  }

  const parsed = parseChannelInput(args[0]);
  if (!parsed) {
    await reply(sock, msg,
      `❌ Link atau ID saluran tidak valid.\n` +
      `Contoh: \`${p}setsaluran https://whatsapp.com/channel/0029VaXXXXXX\``
    );
    return;
  }

  try {
    const meta = await sock.newsletterMetadata(parsed.type, parsed.value);
    if (!meta?.id) {
      await reply(sock, msg, '❌ Saluran tidak ditemukan. Pastikan link saluran benar.');
      return;
    }

    const name = meta.thread_metadata?.name?.text || meta.name || meta.id;
    const role = meta.viewer_metadata?.role || 'UNKNOWN';

    setSetting(SETTING_CHANNEL_JID, meta.id);
    setSetting(SETTING_CHANNEL_NAME, name);

    const isAllowedRole = role === 'OWNER' || role === 'ADMIN';
    const roleNote = isAllowedRole
      ? `✅ Peran bot di saluran: *${role}* (siap mengirim).`
      : `⚠️ Peran bot di saluran: *${role}*.\nJadikan nomor bot sebagai *Admin Saluran* dulu agar bisa mengirim postingan.`;

    await reply(sock, msg,
      `✅ *Saluran tujuan disimpan!*\n` +
      `• Nama : *${name}*\n` +
      `• ID   : \`${meta.id}\`\n` +
      `${roleNote}\n\n` +
      `Cara kirim ke saluran:\n` +
      `• Balas stiker bersuara dengan \`${p}kirims\`\n` +
      `• Atau kirim video dengan caption \`${p}ssaluran [teks opsional]\``
    );
  } catch (err) {
    logger.error({ err }, 'Gagal mengambil metadata saluran');
    await reply(sock, msg, `❌ Gagal mengecek saluran: ${err.message || 'Coba periksa link saluran.'}`);
  }
}

/** Handler .kirims / .ssaluran */
export async function handleKirimSaluranCommand(sock, msg, args, { senderJid }) {
  if (!(await isAdmin(sock, msg, senderJid))) {
    logger.warn({ command: 'kirims', sender: maskJid(senderJid) }, 'Perintah admin diabaikan: bukan ADMINS');
    return;
  }

  const p = config.cmdPrefix;
  const channelJid  = getSetting(SETTING_CHANNEL_JID);
  const channelName = getSetting(SETTING_CHANNEL_NAME) || channelJid;

  if (!channelJid) {
    await reply(sock, msg,
      `❌ Saluran tujuan belum diatur.\n` +
      `Atur dulu dengan: \`${p}setsaluran https://whatsapp.com/channel/KODE\``
    );
    return;
  }

  // Opsi 1: Balas stiker yang sudah jadi → langsung teruskan ke saluran
  const quoted = getQuotedMessage(msg);
  if (quoted && isStickerMessage(quoted)) {
    await reply(sock, msg, `⏳ *Mengirim stiker ke saluran "${channelName}"...*`);

    const jobId  = crypto.randomUUID().slice(0, 8);
    const jobLog = logger.child({ jobId, mode: 'CHANNEL_FORWARD', sender: maskJid(senderJid) });

    enqueueJob(async () => {
      incrementJobCount();
      try {
        const result = await forwardSoundStickerToJid(sock, channelJid, quoted);
        if (!result.success) {
          incrementFailCount();
          if (result.missingAudio) {
            await reply(sock, msg,
              `⚠️ Audio pada stiker yang dibalas tidak terbaca karena WhatsApp memotong data audio saat *reply*.\n\n` +
              `Silakan *kirim/teruskan ulang* stiker bersuara tersebut ke chat ini, lalu balas stiker yang baru dikirim itu dengan \`${p}kirims\`.`
            );
          } else {
            await reply(sock, msg, `❌ Gagal mengirim stiker ke saluran: ${result.error || 'Ditolak server.'}`);
          }
          return;
        }
        await reply(sock, msg, `✅ Stiker bersuara berhasil dikirim ke saluran *${channelName}*!`);
        jobLog.info({ hasAudio: result.hasAudio }, 'Stiker berhasil dikirim ke saluran');
      } catch (err) {
        jobLog.error({ err }, 'Error kirim stiker ke saluran');
        incrementFailCount();
        await reply(sock, msg, '❌ Terjadi kesalahan saat mengirim ke saluran.');
      }
    }, { jobId });
    return;
  }

  // Opsi 2: Kirim/balas video (+ teks opsional) → proses jadi stiker bersuara & kirim ke saluran
  const targetMsg = findVideoTargetMsg(msg);
  if (targetMsg) {
    const overlayText = args.join(' ').trim();
    await enqueueVideoSoundStickerJob({
      sock,
      msg,
      targetMsg,
      overlayText,
      senderJid,
      targetJid: channelJid,
      quoteTarget: null,
      onSuccess: async () => {
        await reply(sock, msg, `✅ Stiker bersuara berhasil dikirim ke saluran *${channelName}*!`);
      },
    });
    return;
  }

  await reply(sock, msg,
    `📢 *Cara kirim ke saluran (${channelName}):*\n` +
    `• Balas stiker bersuara dengan \`${p}kirims\`\n` +
    `• Atau kirim/balas video dengan \`${p}ssaluran [teks opsional]\``
  );
}
