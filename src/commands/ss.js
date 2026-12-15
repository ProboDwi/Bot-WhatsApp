// src/commands/ss.js
// Mode A: .ss [teks opsional] — Stiker bersuara dengan audio asli dari video
// Jika ada teks setelah .ss, teks akan di-overlay ke video sebelum dikonversi.
// Library wa-sound-sticker menangani semua konversi internal.

import { promises as fs }       from 'fs';
import crypto                   from 'crypto';
import { downloadMediaMessage } from '@whiskeysockets/baileys';
import { logger }               from '../utils/logger.js';
import { reply }                from '../utils/reply.js';
import { createTempPath, cleanupFiles } from '../utils/tempFiles.js';
import { validateVisualBuffer }         from '../services/mediaValidator.js';
import { addTextOverlay }               from '../services/textOverlay.js';
import { sendSoundStickerFromVideo }    from '../services/stickerSender.js';
import { enqueueJob }                   from '../queue/jobQueue.js';
import { incrementJobCount, incrementFailCount } from '../store/database.js';
import { getMediaType, getQuotedMessage, maskJid } from '../core/commandParser.js';
import { config } from '../utils/config.js';

/** Cari pesan video/GIF dari pesan langsung atau quoted reply */
export function findVideoTargetMsg(msg) {
  const ownType = getMediaType(msg);
  if (ownType === 'video' || ownType === 'gif') {
    return msg;
  }
  const quoted = getQuotedMessage(msg);
  if (quoted) {
    const qType = getMediaType(quoted);
    if (qType === 'video' || qType === 'gif') return quoted;
  }
  return null;
}

/** Proses video/GIF menjadi stiker bersuara dan kirim ke targetJid */
export async function enqueueVideoSoundStickerJob({
  sock,
  msg,
  targetMsg,
  overlayText,
  senderJid,
  targetJid,
  quoteTarget = msg,
  onSuccess = null,
}) {
  const prosesMsg = overlayText
    ? `⏳ *Sedang diproses...* Menambahkan teks "_${overlayText}_", mohon tunggu.`
    : '⏳ *Sedang diproses...* Mohon tunggu sebentar.';
  await reply(sock, msg, prosesMsg);

  const jobId  = crypto.randomUUID().slice(0, 8);
  const jobLog = logger.child({ jobId, mode: 'A', sender: maskJid(senderJid), target: maskJid(targetJid) });

  enqueueJob(async () => {
    incrementJobCount();
    const tempFiles = [];

    try {
      jobLog.info({ hasOverlay: Boolean(overlayText) }, 'Job Mode A mulai');

      // 1. Download media dari WhatsApp
      const buffer = await downloadMediaMessage(targetMsg, 'buffer', {});

      // 2. Validasi (magic bytes + ukuran)
      const validation = await validateVisualBuffer(buffer);
      if (!validation.valid) {
        await reply(sock, msg, `❌ ${validation.error}`);
        return;
      }

      if (validation.mime.startsWith('image/') && validation.mime !== 'image/gif') {
        await reply(sock, msg,
          `❌ File yang dikirim adalah gambar, bukan video.\n` +
          `Gunakan \`${config.cmdPrefix}ssuara\` untuk membuat stiker dari gambar.`
        );
        return;
      }

      // 3. Simpan ke tmp
      const videoPath = createTempPath(validation.ext || 'mp4');
      tempFiles.push(videoPath);
      await fs.writeFile(videoPath, buffer);

      // 4. Overlay teks (jika ada)
      let finalVideoPath = videoPath;
      if (overlayText) {
        try {
          const ext = validation.ext || 'mp4';
          const { outputPath } = await addTextOverlay(videoPath, overlayText, ext);
          if (outputPath !== videoPath) {
            tempFiles.push(outputPath);
          }
          finalVideoPath = outputPath;
          jobLog.debug({ outputPath }, 'Text overlay diterapkan');
        } catch (overlayErr) {
          jobLog.warn({ overlayErr }, 'Gagal menambahkan teks overlay, lanjut tanpa teks');
          await reply(sock, msg,
            `⚠️ Gagal menambahkan teks (kemungkinan karakter tidak didukung), ` +
            `melanjutkan tanpa teks...`
          );
        }
      }

      // 5. Kirim stiker bersuara
      const result = await sendSoundStickerFromVideo(sock, targetJid, finalVideoPath, quoteTarget);

      if (!result.success) {
        if (result.error?.includes('no audio') || result.error?.includes('Audio stream')) {
          await reply(sock, msg,
            `❌ Video ini tidak memiliki suara.\n` +
            `Gunakan \`${config.cmdPrefix}ssuara\` untuk menambahkan audio sendiri.`
          );
        } else {
          await reply(sock, msg, `❌ Gagal membuat stiker: ${result.error || 'Silakan coba lagi.'}`);
        }
        incrementFailCount();
        return;
      }

      if (onSuccess) {
        await onSuccess();
      }
      jobLog.info('Job Mode A selesai');

    } catch (err) {
      jobLog.error({ err }, 'Job Mode A error');
      await reply(sock, msg, '❌ Maaf, terjadi kesalahan. Silakan coba lagi.');
      incrementFailCount();
    } finally {
      await cleanupFiles(...tempFiles);
    }
  }, { jobId });
}

export async function handleSsCommand(sock, msg, args, { chatJid, senderJid }) {
  const targetMsg = findVideoTargetMsg(msg);

  if (!targetMsg) {
    await reply(sock, msg,
      `❌ Perintah *${config.cmdPrefix}ss* harus dipakai pada video.\n` +
      `• Kirim video dengan caption \`${config.cmdPrefix}ss\`\n` +
      `• Tambahkan teks: \`${config.cmdPrefix}ss Teks yang diinginkan\`\n` +
      `• Atau balas pesan video dengan \`${config.cmdPrefix}ss\``
    );
    return;
  }

  const overlayText = args.join(' ').trim();
  await enqueueVideoSoundStickerJob({
    sock,
    msg,
    targetMsg,
    overlayText,
    senderJid,
    targetJid: chatJid,
    quoteTarget: msg,
  });
}
