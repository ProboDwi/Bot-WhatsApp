// src/commands/wm.js
// Perintah .wm — Remake watermark stiker orang lain menjadi WM bot (Created by • @dwibot)
// Mendukung stiker statis, stiker animasi, maupun stiker bersuara.

import crypto from 'crypto';
import { extractSoundStickerInfo } from 'wa-sound-sticker';
import { logger } from '../utils/logger.js';
import { reply } from '../utils/reply.js';
import { remakeStickerWatermark } from '../services/stickerSender.js';
import { enqueueJob } from '../queue/jobQueue.js';
import { incrementJobCount, incrementFailCount } from '../store/database.js';
import { getQuotedMessage, maskJid } from '../core/commandParser.js';
import { config } from '../utils/config.js';

export async function handleWmCommand(sock, msg, _args, { chatJid, senderJid }) {
  const quoted = getQuotedMessage(msg);
  if (!quoted || !extractSoundStickerInfo(quoted)) {
    await reply(sock, msg,
      `❌ Balas sebuah stiker dengan \`${config.cmdPrefix}wm\` untuk mengganti watermark menjadi *${config.packName} • ${config.publisher}*.`
    );
    return;
  }

  await reply(sock, msg, '⏳ *Mengganti watermark stiker...*');

  const jobId  = crypto.randomUUID().slice(0, 8);
  const jobLog = logger.child({ jobId, mode: 'WM', sender: maskJid(senderJid) });

  enqueueJob(async () => {
    incrementJobCount();
    try {
      jobLog.info('Job remake WM mulai');
      const result = await remakeStickerWatermark(sock, chatJid, quoted, msg);

      if (!result.success) {
        incrementFailCount();
        await reply(sock, msg, `❌ Gagal mengganti watermark stiker: ${result.error || 'Silakan coba lagi.'}`);
        return;
      }

      jobLog.info({ hasAudio: result.hasAudio }, 'Job remake WM selesai');
    } catch (err) {
      jobLog.error({ err }, 'Job remake WM error');
      incrementFailCount();
      await reply(sock, msg, '❌ Maaf, terjadi kesalahan saat mengganti watermark.');
    }
  }, { jobId });
}
