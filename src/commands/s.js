// src/commands/s.js
// Perintah .s [teks opsional] — Buat stiker biasa (tanpa audio) dari gambar statis, GIF, atau video

import { promises as fs }       from 'fs';
import crypto                   from 'crypto';
import { downloadMediaMessage } from '@whiskeysockets/baileys';
import { logger }               from '../utils/logger.js';
import { reply }                from '../utils/reply.js';
import { createTempPath, cleanupFiles } from '../utils/tempFiles.js';
import { validateVisualBuffer }         from '../services/mediaValidator.js';
import { addTextOverlay }               from '../services/textOverlay.js';
import { sendPlainSticker }             from '../services/stickerSender.js';
import { enqueueJob }                   from '../queue/jobQueue.js';
import { incrementJobCount, incrementFailCount } from '../store/database.js';
import { getMediaType, getQuotedMessage, maskJid } from '../core/commandParser.js';
import { config } from '../utils/config.js';

function findVisualTargetMsg(msg) {
  const ownType = getMediaType(msg);
  if (ownType === 'image' || ownType === 'gif' || ownType === 'video') {
    return msg;
  }
  const quoted = getQuotedMessage(msg);
  if (quoted) {
    const qType = getMediaType(quoted);
    if (qType === 'image' || qType === 'gif' || qType === 'video') return quoted;
  }
  return null;
}

export async function handleSCommand(sock, msg, args, { chatJid, senderJid }) {
  const targetMsg = findVisualTargetMsg(msg);
  const p = config.cmdPrefix;

  if (!targetMsg) {
    await reply(sock, msg,
      `❌ Perintah *${p}s* harus dipakai pada gambar, GIF, atau video.\n` +
      `• Kirim gambar/GIF/video dengan caption \`${p}s\`\n` +
      `• (Opsional) Tambahkan teks: \`${p}s Teks di sini\`\n` +
      `• Atau balas media dengan \`${p}s\``
    );
    return;
  }

  const overlayText = args.join(' ').trim();
  const prosesMsg = overlayText
    ? `⏳ *Membuat stiker...* Menambahkan teks "_${overlayText}_", mohon tunggu.`
    : '⏳ *Membuat stiker...* Mohon tunggu sebentar.';
  await reply(sock, msg, prosesMsg);

  const jobId  = crypto.randomUUID().slice(0, 8);
  const jobLog = logger.child({ jobId, mode: 'PLAIN_STICKER', sender: maskJid(senderJid) });

  enqueueJob(async () => {
    incrementJobCount();
    const tempFiles = [];

    try {
      jobLog.info({ hasOverlay: Boolean(overlayText) }, 'Job stiker biasa mulai');

      const buffer = await downloadMediaMessage(targetMsg, 'buffer', {});
      const validation = await validateVisualBuffer(buffer);
      if (!validation.valid) {
        await reply(sock, msg, `❌ ${validation.error}`);
        return;
      }

      const ext = validation.ext || 'jpg';
      const mediaPath = createTempPath(ext);
      tempFiles.push(mediaPath);
      await fs.writeFile(mediaPath, buffer);

      let finalPath = mediaPath;
      if (overlayText) {
        try {
          const { outputPath } = await addTextOverlay(mediaPath, overlayText, ext);
          if (outputPath !== mediaPath) {
            tempFiles.push(outputPath);
          }
          finalPath = outputPath;
        } catch (overlayErr) {
          jobLog.warn({ overlayErr }, 'Gagal menambahkan teks overlay, lanjut tanpa teks');
          await reply(sock, msg, '⚠️ Gagal menambahkan teks, melanjutkan tanpa teks...');
        }
      }

      const result = await sendPlainSticker(sock, chatJid, finalPath, msg);
      if (!result.success) {
        await reply(sock, msg, `❌ Gagal membuat stiker: ${result.error || 'Silakan coba lagi.'}`);
        incrementFailCount();
        return;
      }

      jobLog.info('Job stiker biasa selesai');
    } catch (err) {
      jobLog.error({ err }, 'Job stiker biasa error');
      await reply(sock, msg, '❌ Maaf, terjadi kesalahan. Silakan coba lagi.');
      incrementFailCount();
    } finally {
      await cleanupFiles(...tempFiles);
    }
  }, { jobId });
}
