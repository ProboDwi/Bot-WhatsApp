// src/core/eventHandler.js
// Pusat routing pesan masuk ke command handler yang sesuai

import { logger }                                from '../utils/logger.js';
import { isBlocked }                             from '../store/database.js';
import { checkRateLimit, consumeRateLimit }      from './rateLimiter.js';
import {
  parseCommand,
  getSenderJid,
  getChatJid,
  getMediaType,
  maskJid,
} from './commandParser.js';
import { reply }                                 from '../utils/reply.js';
import { handleSsCommand }                       from '../commands/ss.js';
import { handleSCommand }                        from '../commands/s.js';
import { handleSsuaraCommand, handleIncomingAudio, hasPendingSession } from '../commands/ssuara.js';
import { handleHelpCommand }                     from '../commands/help.js';
import { handlePingCommand }                     from '../commands/ping.js';
import { handleBatalCommand }                    from '../commands/batal.js';
import { handleAdminCommand }                    from '../commands/admin.js';
import { handleSetSaluranCommand, handleKirimSaluranCommand } from '../commands/saluran.js';
import { handleWmCommand }                       from '../commands/wm.js';
import { handleUnduhCommand }                    from '../commands/unduh.js';
import { cacheIncomingSoundSticker }             from '../services/stickerSender.js';

/** Perintah yang terkena rate limit */
const RATE_LIMITED_COMMANDS = new Set(['s', 'stiker', 'sticker', 'ss', 'ssuara', 'wm', 'unduh']);

/** Handler utama untuk setiap pesan masuk */
export async function handleMessage(sock, msg) {
  const chatJid   = getChatJid(msg);
  const senderJid = getSenderJid(msg);

  if (!chatJid || !senderJid) return;

  // Abaikan pesan siaran/status
  if (chatJid === 'status@broadcast') return;

  // Abaikan pesan dari nomor yang diblokir
  if (isBlocked(senderJid)) {
    logger.debug({ sender: maskJid(senderJid) }, 'Pesan dari pengguna terblokir, diabaikan');
    return;
  }

  // Simpan cache metadata jika pesan masuk adalah stiker bersuara
  cacheIncomingSoundSticker(msg);

  const mediaType = getMediaType(msg);

  // Tangkap audio masuk untuk sesi Mode B yang sedang aktif
  if (mediaType === 'audio' && hasPendingSession(chatJid, senderJid)) {
    await handleIncomingAudio(sock, msg, chatJid, senderJid);
    return;
  }

  // Parse perintah
  const parsed = parseCommand(msg);
  if (!parsed) return;

  const { command, args } = parsed;

  // Rate limiting untuk perintah berat
  if (RATE_LIMITED_COMMANDS.has(command)) {
    const rateCheck = checkRateLimit(senderJid);
    if (!rateCheck.allowed) {
      const waitMsg = rateCheck.reason === 'per_min'
        ? `⏳ Terlalu banyak permintaan. Tunggu ${rateCheck.waitSec} detik.`
        : `⏳ Batas per jam tercapai. Tunggu ${Math.ceil(rateCheck.waitSec / 60)} menit.`;
      await reply(sock, msg, waitMsg);
      return;
    }
    consumeRateLimit(senderJid);
  }

  logger.info({
    command,
    sender: maskJid(senderJid),
    chat:   maskJid(chatJid),
  }, 'Perintah diterima');

  // Routing perintah
  const ctx = { chatJid, senderJid };

  switch (command) {
    case 's':
    case 'stiker':
    case 'sticker':
      await handleSCommand(sock, msg, args, ctx);
      break;

    case 'ss':
      await handleSsCommand(sock, msg, args, ctx);
      break;

    case 'ssuara':
      await handleSsuaraCommand(sock, msg, args, ctx);
      break;

    case 'wm':
      await handleWmCommand(sock, msg, args, ctx);
      break;

    case 'unduh':
      await handleUnduhCommand(sock, msg, args, ctx);
      break;

    case 'help':
    case 'bantuan':
      await handleHelpCommand(sock, msg, ctx);
      break;

    case 'ping':
      await handlePingCommand(sock, msg);
      break;

    case 'batal':
    case 'cancel':
      await handleBatalCommand(sock, msg, ctx);
      break;

    case 'block':
    case 'unblock':
    case 'stats':
      await handleAdminCommand(sock, msg, command, args, ctx);
      break;

    case 'setsaluran':
      await handleSetSaluranCommand(sock, msg, args, ctx);
      break;

    case 'kirims':
    case 'ssaluran':
      await handleKirimSaluranCommand(sock, msg, args, ctx);
      break;

    default:
      // Perintah tidak dikenal — abaikan tanpa membalas
      break;
  }
}
