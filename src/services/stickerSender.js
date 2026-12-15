// src/services/stickerSender.js
// Kirim stiker bersuara menggunakan wa-sound-sticker
//
// Library ini sudah menangani:
//   - Konversi visual → WebP 512x512 dengan EXIF sound-sha256
//   - Konversi audio → Ogg/Opus mono 48kHz
//   - Patch proto Baileys (field 134: audioStickerMessage)
//   - Upload ke server WhatsApp
//   - Pengiriman pesan
//
// API: sendSoundSticker(sock, jid, options, sendOptions?)
//   filePath     : path visual (image/gif/video original)
//   audioPath    : path audio (Mode B — user provided)
//   useVideoAudio: true (Mode A — gunakan audio dari video)
//   fit          : 'contain' | 'cover'
//   packName     : nama pack stiker
//   publisher    : nama publisher
//   emojis       : array emoji

import { createHash } from 'node:crypto';
import { proto } from '@whiskeysockets/baileys';
import {
  sendSoundSticker as libSend,
  downloadSoundSticker,
  extractSoundStickerInfo,
  installSoundStickerCodec,
  buildWhatsAppStickerMeta,
  injectWhatsAppExif,
  parseWebpInfo,
} from 'wa-sound-sticker';
import { logger }  from '../utils/logger.js';
import { config }  from '../utils/config.js';
import { maskJid } from '../core/commandParser.js';
import { saveCachedSticker, getCachedSticker } from '../store/database.js';

installSoundStickerCodec(proto);

/** Simpan pesan stiker bersuara ke cache SQLite agar tetap punya audio saat di-reply */
function cacheSoundStickerMessage(msgId, keyObj, messageObj) {
  try {
    if (!msgId || !messageObj) return;
    const encoded = proto.Message.encode(messageObj).finish();
    saveCachedSticker(msgId, keyObj, encoded);
  } catch (err) {
    logger.debug({ err: err.message }, 'Gagal menyimpan cache stiker');
  }
}

/** Cache stiker bersuara yang masuk dari pesan WhatsApp (sebelum di-reply) */
export function cacheIncomingSoundSticker(msg) {
  try {
    if (!msg?.key?.id || !msg?.message) return;
    const info = extractSoundStickerInfo(msg);
    if (info?.hasAudio) {
      cacheSoundStickerMessage(msg.key.id, msg.key, msg.message);
    }
  } catch {}
}

/** Cache stiker bersuara yang baru saja dikirim oleh bot */
function cacheSentSoundSticker(res) {
  if (res?.hasAudio && res?.fullMsg?.key?.id && !res.fullMsg.key.remoteJid?.endsWith('@newsletter')) {
    cacheSoundStickerMessage(res.fullMsg.key.id, res.fullMsg.key, res.fullMsg.message);
  }
}

/**
 * Mode A: Kirim stiker bersuara dari video (audio otomatis diambil dari video)
 *
 * @param {object} sock       - Baileys socket
 * @param {string} jid        - JID tujuan
 * @param {string} videoPath  - Path file video original
 * @param {object} quotedMsg  - Pesan asli untuk quoted reply
 * @returns {Promise<{ success: boolean, error?: string }>}
 */
export async function sendSoundStickerFromVideo(sock, jid, videoPath, quotedMsg = null) {
  try {
    logger.debug({ jid: maskJid(jid), videoPath }, 'Mengirim stiker bersuara (Mode A)');

    const sendOpts = quotedMsg ? { quoted: quotedMsg } : {};

    const res = await libSend(sock, jid, {
      filePath:      videoPath,
      useVideoAudio: true,
      fit:           'contain',
      packName:      config.packName,
      publisher:     config.publisher,
      emojis:        ['🔊'],
      maxDurationSec: config.maxAudioSeconds,
      mediaUploadTimeoutMs: 60_000,
    }, sendOpts);

    cacheSentSoundSticker(res);
    logger.info({ jid: maskJid(jid) }, 'Stiker bersuara (Mode A) berhasil dikirim');
    return { success: true };

  } catch (err) {
    logger.error({ err }, 'Gagal mengirim stiker bersuara (Mode A)');
    return { success: false, error: err.message };
  }
}

/**
 * Mode B: Kirim stiker bersuara dari visual + audio terpisah
 *
 * @param {object} sock        - Baileys socket
 * @param {string} jid         - JID tujuan
 * @param {string} visualPath  - Path file visual original (image/gif/video)
 * @param {string} audioPath   - Path file audio original (mp3/m4a/ogg/wav)
 * @param {object} quotedMsg   - Pesan asli untuk quoted reply
 * @returns {Promise<{ success: boolean, error?: string }>}
 */
export async function sendSoundStickerWithAudio(sock, jid, visualPath, audioPath, quotedMsg = null) {
  try {
    logger.debug({ jid: maskJid(jid), visualPath, audioPath }, 'Mengirim stiker bersuara (Mode B)');

    const sendOpts = quotedMsg ? { quoted: quotedMsg } : {};

    const res = await libSend(sock, jid, {
      filePath:  visualPath,
      audioPath: audioPath,
      fit:       'contain',
      packName:  config.packName,
      publisher: config.publisher,
      emojis:    ['🔊'],
      maxDurationSec: config.maxAudioSeconds,
      mediaUploadTimeoutMs: 60_000,
    }, sendOpts);

    cacheSentSoundSticker(res);
    logger.info({ jid: maskJid(jid) }, 'Stiker bersuara (Mode B) berhasil dikirim');
    return { success: true };

  } catch (err) {
    logger.error({ err }, 'Gagal mengirim stiker bersuara (Mode B)');
    return { success: false, error: err.message };
  }
}

/**
 * Kirim stiker biasa (tanpa audio) dari gambar statis, GIF, atau video.
 *
 * @param {object} sock       - Baileys socket
 * @param {string} jid        - JID tujuan
 * @param {string} visualPath - Path file gambar/GIF/video
 * @param {object} quotedMsg  - Pesan asli untuk quoted reply
 * @returns {Promise<{ success: boolean, error?: string }>}
 */
export async function sendPlainSticker(sock, jid, visualPath, quotedMsg = null) {
  try {
    logger.debug({ jid: maskJid(jid), visualPath }, 'Mengirim stiker biasa (tanpa audio)');

    const sendOpts = quotedMsg ? { quoted: quotedMsg } : {};

    await libSend(sock, jid, {
      filePath:      visualPath,
      useVideoAudio: false,
      fit:           'contain',
      packName:      config.packName,
      publisher:     config.publisher,
      emojis:        ['✨'],
      mediaUploadTimeoutMs: 60_000,
    }, sendOpts);

    logger.info({ jid: maskJid(jid) }, 'Stiker biasa berhasil dikirim');
    return { success: true };
  } catch (err) {
    logger.error({ err }, 'Gagal mengirim stiker biasa');
    return { success: false, error: err.message };
  }
}

/**
 * Sisipkan ulang EXIF watermark bot (PACK_NAME & PUBLISHER dari .env) ke buffer WebP.
 * Mempertahankan sound-sha256 jika stiker memiliki audio.
 */
function repackStickerBufferWithBotWm(webpBuffer, { audioBuffer = null, emojis = null, audioSeconds = null } = {}) {
  const defaultEmoji = audioBuffer ? '🔊' : '✨';
  const emojiList = emojis ? [String(emojis)] : [defaultEmoji];
  const soundSha256 = audioBuffer
    ? createHash('sha256').update(audioBuffer).digest('base64')
    : null;

  const meta = buildWhatsAppStickerMeta({
    packName: config.packName,
    publisher: config.publisher,
    emojis: emojiList,
    soundSha256,
  });

  const animDurationMs = audioBuffer
    ? Math.max(500, Math.min(10_000, Math.round((audioSeconds || 2) * 1000)))
    : 0;

  const retaggedWebp = injectWhatsAppExif(webpBuffer, meta, {
    forceAnimatedDurationMs: animDurationMs,
  });
  const info = parseWebpInfo(retaggedWebp);

  return {
    webpBuffer: retaggedWebp,
    width: info.width || 512,
    height: info.height || 512,
    isAnimated: info.isAnimated,
    emojis: emojiList,
  };
}

/**
 * Resolve & kirim stiker (dengan optional quoted reply) memakai WM bot.
 * Dipakai bersama oleh .wm (remake WM) dan .kirims (teruskan ke saluran).
 */
async function sendStickerWithBotWm(sock, targetJid, quotedStickerMsg, { requireAudio = false, quoteReply = null } = {}) {
  let sourceMsg = quotedStickerMsg;
  let info = extractSoundStickerInfo(sourceMsg);

  // Jika quote dari WhatsApp menghapus field audio, ambil versi lengkap dari cache berdasarkan stanzaId
  if (!info?.hasAudio && quotedStickerMsg?.key?.id) {
    const cached = getCachedSticker(quotedStickerMsg.key.id);
    if (cached?.msgBytes) {
      const decodedMsg = proto.Message.decode(cached.msgBytes);
      const cachedCandidate = { key: cached.key || quotedStickerMsg.key, message: decodedMsg };
      const cachedInfo = extractSoundStickerInfo(cachedCandidate);
      if (cachedInfo?.hasAudio) {
        sourceMsg = cachedCandidate;
        info = cachedInfo;
        logger.debug({ msgId: quotedStickerMsg.key.id }, 'Menggunakan metadata stiker bersuara dari cache');
      }
    }
  }

  if (!info) {
    return { success: false, error: 'Pesan yang dibalas bukan stiker yang valid.' };
  }

  if (requireAudio && !info.hasAudio) {
    return {
      success: false,
      missingAudio: true,
      error: 'Audio pada stiker yang dibalas tidak terbaca (terhapus oleh fitur quote WhatsApp).',
    };
  }

  const downloaded = await downloadSoundSticker(sourceMsg);
  if (!downloaded?.stickerBuffer) {
    return { success: false, error: 'Gagal mengunduh data stiker.' };
  }
  if (requireAudio && !downloaded.audioBuffer) {
    return { success: false, error: 'Gagal mengunduh audio stiker.' };
  }

  const repacked = repackStickerBufferWithBotWm(downloaded.stickerBuffer, {
    audioBuffer: downloaded.audioBuffer,
    emojis: downloaded.emojis,
    audioSeconds: downloaded.audioSeconds,
  });

  const sendOpts = quoteReply ? { quoted: quoteReply } : {};

  const res = await libSend(sock, targetJid, {
    webpBuffer:    repacked.webpBuffer,
    audioBuffer:   downloaded.audioBuffer,
    width:         repacked.width,
    height:        repacked.height,
    isAnimated:    repacked.isAnimated,
    emojis:        repacked.emojis,
    audioSeconds:  downloaded.audioSeconds,
    audioMimetype: downloaded.audioBuffer ? (downloaded.audioMimetype || 'audio/ogg; codecs=opus') : null,
    packName:      config.packName,
    publisher:     config.publisher,
    mediaUploadTimeoutMs: 60_000,
  }, sendOpts);

  cacheSentSoundSticker(res);

  return {
    success: true,
    hasAudio: Boolean(downloaded.audioBuffer),
    isAnimated: repacked.isAnimated,
  };
}

/**
 * Kirim ulang stiker bersuara yang sudah ada ke JID tujuan (termasuk saluran @newsletter)
 * sekaligus mengganti watermark EXIF menjadi milik bot.
 *
 * @param {object} sock             - Baileys socket
 * @param {string} targetJid        - JID tujuan (@s.whatsapp.net / @g.us / @newsletter)
 * @param {object} quotedStickerMsg - Pesan stiker bersuara yang di-quote
 * @returns {Promise<{ success: boolean, hasAudio?: boolean, missingAudio?: boolean, error?: string }>}
 */
export async function forwardSoundStickerToJid(sock, targetJid, quotedStickerMsg) {
  try {
    logger.debug({ jid: maskJid(targetJid) }, 'Mengirim ulang stiker bersuara ke target JID');
    const result = await sendStickerWithBotWm(sock, targetJid, quotedStickerMsg, {
      requireAudio: true,
      quoteReply: null,
    });
    if (result.success) {
      logger.info({ jid: maskJid(targetJid), hasAudio: result.hasAudio }, 'Stiker bersuara berhasil diteruskan ke target');
    }
    return result;
  } catch (err) {
    logger.error({ err }, 'Gagal meneruskan stiker bersuara');
    return { success: false, error: err.message };
  }
}

/**
 * Remake watermark stiker (statis, animasi, maupun bersuara) menjadi WM bot.
 *
 * @param {object} sock             - Baileys socket
 * @param {string} chatJid          - JID chat tujuan
 * @param {object} quotedStickerMsg - Pesan stiker yang dibalas
 * @param {object} replyTargetMsg   - Pesan perintah .wm untuk di-quote
 * @returns {Promise<{ success: boolean, hasAudio?: boolean, error?: string }>}
 */
export async function remakeStickerWatermark(sock, chatJid, quotedStickerMsg, replyTargetMsg = null) {
  try {
    logger.debug({ jid: maskJid(chatJid) }, 'Remake WM stiker');
    const result = await sendStickerWithBotWm(sock, chatJid, quotedStickerMsg, {
      requireAudio: false,
      quoteReply: replyTargetMsg,
    });
    if (result.success) {
      logger.info({ jid: maskJid(chatJid), hasAudio: result.hasAudio }, 'Remake WM stiker berhasil');
    }
    return result;
  } catch (err) {
    logger.error({ err }, 'Gagal remake WM stiker');
    if (err.message?.includes('Invalid WebP RIFF')) {
      return { success: false, error: 'Format stiker ini tidak didukung (khusus stiker WebP).' };
    }
    return { success: false, error: err.message };
  }
}
