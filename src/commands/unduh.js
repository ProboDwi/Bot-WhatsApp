// src/commands/unduh.js
// Perintah .unduh <link> — Unduh video TikTok (tanpa watermark) atau YouTube

import crypto from 'node:crypto';
import { promises as fs } from 'node:fs';
import { logger } from '../utils/logger.js';
import { reply } from '../utils/reply.js';
import { config } from '../utils/config.js';
import { cleanupFiles } from '../utils/tempFiles.js';
import { enqueueDownloadJob } from '../queue/jobQueue.js';
import { incrementJobCount, incrementFailCount } from '../store/database.js';
import { extractBody, getQuotedMessage, maskJid } from '../core/commandParser.js';
import { parseSupportedVideoUrl, downloadVideoFromUrl } from '../services/videoDownloader.js';

export async function handleUnduhCommand(sock, msg, args, { chatJid, senderJid }) {
  const p = config.cmdPrefix;
  let rawInput = args.join(' ').trim();

  // Jika link tidak ditulis langsung, cek pesan yang di-reply
  if (!rawInput) {
    const quoted = getQuotedMessage(msg);
    if (quoted) {
      rawInput = extractBody(quoted).trim();
    }
  }

  const parsed = parseSupportedVideoUrl(rawInput);
  if (!parsed) {
    await reply(sock, msg,
      `❌ Sertakan link TikTok atau YouTube yang valid.\n\n` +
      `Contoh:\n` +
      `• \`${p}unduh https://vt.tiktok.com/xxxxxx\`\n` +
      `• \`${p}unduh https://youtu.be/xxxxxx\``
    );
    return;
  }

  const platformLabel = parsed.platform === 'tiktok' ? 'TikTok (tanpa watermark)' : 'YouTube';
  await reply(sock, msg, `⏳ *Mengunduh video ${platformLabel}...* Mohon tunggu sebentar.`);

  const jobId  = crypto.randomUUID().slice(0, 8);
  const jobLog = logger.child({ jobId, mode: 'UNDUH', platform: parsed.platform, sender: maskJid(senderJid) });

  enqueueDownloadJob(async () => {
    incrementJobCount();
    const tempFiles = [];

    try {
      jobLog.info({ url: parsed.url }, 'Job unduh mulai');
      const result = await downloadVideoFromUrl(parsed.url, parsed.platform);

      if (result.type === 'images') {
        tempFiles.push(...result.paths);
        const captionBase = [result.author, result.title].filter(Boolean).join(' — ').slice(0, 400);

        for (let i = 0; i < result.paths.length; i++) {
          const buf = await fs.readFile(result.paths[i]);
          await sock.sendMessage(chatJid, {
            image: buf,
            ...(i === 0 && captionBase ? { caption: captionBase } : {}),
          }, { quoted: i === 0 ? msg : undefined });
        }
        jobLog.info({ count: result.paths.length }, 'Slide TikTok berhasil dikirim');
        return;
      }

      tempFiles.push(result.path);
      const videoBuffer = await fs.readFile(result.path);
      const caption = [result.author, result.title].filter(Boolean).join(' — ').slice(0, 500);

      await sock.sendMessage(chatJid, {
        video: videoBuffer,
        mimetype: 'video/mp4',
        ...(caption ? { caption } : {}),
      }, { quoted: msg });

      jobLog.info({ sizeBytes: videoBuffer.length }, 'Video berhasil dikirim');
    } catch (err) {
      jobLog.error({ err: err.message }, 'Job unduh gagal');
      incrementFailCount();

      if (err.message?.startsWith('FILE_TOO_LARGE:')) {
        await reply(sock, msg,
          `❌ Ukuran video melebihi batas *${config.maxDownloadMb} MB*. Coba video yang berdurasi lebih pendek.`
        );
      } else {
        await reply(sock, msg,
          `❌ Gagal mengunduh video dari link tersebut. Pastikan link benar, tidak bersifat privat, dan coba lagi.`
        );
      }
    } finally {
      await cleanupFiles(...tempFiles);
    }
  }, { jobId });
}
