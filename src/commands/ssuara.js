// src/commands/ssuara.js
// Mode B: .ssuara [teks opsional] — Stiker bersuara dari gambar/GIF/video + audio dari pengguna
// Jika ada teks setelah .ssuara, teks akan di-overlay ke visual sebelum dikonversi.

import { promises as fs }       from 'fs';
import crypto                   from 'crypto';
import { downloadMediaMessage } from '@whiskeysockets/baileys';
import { logger }               from '../utils/logger.js';
import { reply }                from '../utils/reply.js';
import { createTempPath, cleanupFiles } from '../utils/tempFiles.js';
import { validateVisualBuffer, validateAudioBuffer } from '../services/mediaValidator.js';
import { addTextOverlay }                            from '../services/textOverlay.js';
import { sendSoundStickerWithAudio }                 from '../services/stickerSender.js';
import { enqueueJob }                                from '../queue/jobQueue.js';
import { incrementJobCount, incrementFailCount }      from '../store/database.js';
import { getMediaType, getQuotedMessage, maskJid }   from '../core/commandParser.js';
import { config } from '../utils/config.js';

// ─── Session Store ────────────────────────────────────────────────────────────
// Map<"chatJid::senderJid", { visualPath, ext, overlayText, originalMsg, timer, tempPaths }>
const sessions = new Map();

function sessionKey(chatJid, senderJid) {
  return `${chatJid}::${senderJid}`;
}

export function hasPendingSession(chatJid, senderJid) {
  return sessions.has(sessionKey(chatJid, senderJid));
}

export async function cancelSession(chatJid, senderJid) {
  const key = sessionKey(chatJid, senderJid);
  if (!sessions.has(key)) return false;
  const { timer, tempPaths } = sessions.get(key);
  clearTimeout(timer);
  sessions.delete(key);
  await cleanupFiles(...(tempPaths || []));
  return true;
}

// ─── Command Handler ──────────────────────────────────────────────────────────

export async function handleSsuaraCommand(sock, msg, args, { chatJid, senderJid }) {
  // Cari media: caption langsung atau quoted reply
  let targetMsg = null;
  const ownType  = getMediaType(msg);

  if (ownType === 'image' || ownType === 'gif' || ownType === 'video') {
    targetMsg = msg;
  } else {
    const quoted = getQuotedMessage(msg);
    if (quoted) {
      const qType = getMediaType(quoted);
      if (qType === 'image' || qType === 'gif' || qType === 'video') targetMsg = quoted;
    }
  }

  if (!targetMsg) {
    await reply(sock, msg,
      `❌ Tidak ada media yang ditemukan.\n` +
      `• Kirim gambar/GIF/video dengan caption \`${config.cmdPrefix}ssuara\`\n` +
      `• Tambahkan teks: \`${config.cmdPrefix}ssuara Teks di sini\`\n` +
      `• Atau balas media dengan \`${config.cmdPrefix}ssuara\``
    );
    return;
  }

  // Ambil teks overlay dari args (semua kata setelah perintah)
  const overlayText = args.join(' ').trim();

  // Batalkan sesi lama jika ada
  await cancelSession(chatJid, senderJid);

  // Download & validasi visual
  let buffer;
  try {
    buffer = await downloadMediaMessage(targetMsg, 'buffer', {});
  } catch {
    await reply(sock, msg, '❌ Gagal mengunduh media. Coba kirim ulang.');
    return;
  }

  const validation = await validateVisualBuffer(buffer);
  if (!validation.valid) {
    await reply(sock, msg, `❌ ${validation.error}`);
    return;
  }

  // Simpan visual ke tmp
  const visualPath = createTempPath(validation.ext || 'jpg');
  await fs.writeFile(visualPath, buffer);

  // Set timer sesi (tunggu audio dari pengguna)
  const waitSec = config.sessionAudioWaitSec;
  const key     = sessionKey(chatJid, senderJid);

  const timer = setTimeout(async () => {
    if (!sessions.has(key)) return;
    const s = sessions.get(key);
    sessions.delete(key);
    await cleanupFiles(...(s.tempPaths || []));
    await sock.sendMessage(chatJid, {
      text: `⏰ Waktu habis (${waitSec} detik). Ketik \`${config.cmdPrefix}ssuara\` lagi untuk memulai ulang.`,
    }).catch(() => {});
  }, waitSec * 1000);

  // Simpan overlayText di session agar bisa dipakai saat audio datang
  sessions.set(key, {
    visualPath,
    ext: validation.ext || 'jpg',
    overlayText,
    originalMsg: msg,
    timer,
    tempPaths: [visualPath],
  });

  const konfirmasi = overlayText
    ? `🎵 *Teks "_${overlayText}_" akan ditambahkan ke stiker.*\n` +
      `Kirim voice note atau file audio dalam ${waitSec} detik.\n` +
      `Ketik \`${config.cmdPrefix}batal\` untuk membatalkan.`
    : `🎵 *Kirim voice note atau file audio dalam ${waitSec} detik.*\n` +
      `Ketik \`${config.cmdPrefix}batal\` untuk membatalkan.`;

  await reply(sock, msg, konfirmasi);
}

// ─── Audio Handler ────────────────────────────────────────────────────────────

export async function handleIncomingAudio(sock, msg, chatJid, senderJid) {
  const key     = sessionKey(chatJid, senderJid);
  const session = sessions.get(key);
  if (!session) return;

  // Hapus sesi segera (cegah race condition)
  clearTimeout(session.timer);
  sessions.delete(key);

  const { visualPath, ext, overlayText, originalMsg, tempPaths } = session;

  await reply(sock, msg, '⏳ *Sedang memproses...* Mohon tunggu sebentar.');

  const jobId  = crypto.randomUUID().slice(0, 8);
  const jobLog = logger.child({ jobId, mode: 'B', sender: maskJid(senderJid) });

  enqueueJob(async () => {
    incrementJobCount();
    const newTemp = [];

    try {
      jobLog.info({ hasOverlay: Boolean(overlayText) }, 'Job Mode B mulai');

      // 1. Download audio
      const audioBuffer = await downloadMediaMessage(msg, 'buffer', {});

      // 2. Validasi audio
      const audioVal = await validateAudioBuffer(audioBuffer);
      if (!audioVal.valid) {
        await reply(sock, msg, `❌ ${audioVal.error}`);
        return;
      }

      // 3. Simpan audio ke tmp
      const audioPath = createTempPath(audioVal.ext || 'ogg');
      newTemp.push(audioPath);
      await fs.writeFile(audioPath, audioBuffer);

      // 4. Overlay teks ke visual (jika ada)
      let finalVisualPath = visualPath;
      if (overlayText) {
        try {
          const { outputPath } = await addTextOverlay(visualPath, overlayText, ext);
          if (outputPath !== visualPath) {
            newTemp.push(outputPath);
          }
          finalVisualPath = outputPath;
          jobLog.debug({ outputPath }, 'Text overlay diterapkan ke visual');
        } catch (overlayErr) {
          jobLog.warn({ overlayErr }, 'Gagal menambahkan teks overlay, lanjut tanpa teks');
          await reply(sock, msg,
            `⚠️ Gagal menambahkan teks, melanjutkan tanpa teks...`
          );
          // Lanjut dengan visual original
        }
      }

      // 5. Kirim stiker bersuara (library handle semua konversi)
      const result = await sendSoundStickerWithAudio(
        sock, chatJid, finalVisualPath, audioPath, originalMsg
      );

      if (!result.success) {
        await reply(sock, msg, `❌ Gagal membuat stiker: ${result.error || 'Silakan coba lagi.'}`);
        incrementFailCount();
        return;
      }

      jobLog.info('Job Mode B selesai');

    } catch (err) {
      jobLog.error({ err }, 'Job Mode B error');
      await reply(sock, msg, '❌ Maaf, terjadi kesalahan. Silakan coba lagi.');
      incrementFailCount();
    } finally {
      await cleanupFiles(...(tempPaths || []), ...newTemp);
    }
  }, { jobId });
}
