// src/core/commandParser.js
// Parsing perintah dari berbagai tipe pesan WhatsApp

import { config } from '../utils/config.js';

const VISUAL_MIME_TYPES = new Set([
  'image/jpeg', 'image/png', 'image/webp', 'image/gif',
  'video/mp4', 'video/quicktime', 'video/webm', 'video/3gpp',
]);

const AUDIO_MIME_TYPES = new Set([
  'audio/ogg', 'audio/mpeg', 'audio/mp4', 'audio/wav',
  'audio/x-wav', 'audio/webm', 'audio/opus', 'audio/aac',
]);

/**
 * Parse perintah dari pesan
 * @returns {{ command: string, args: string[], body: string } | null}
 */
export function parseCommand(msg) {
  const prefix = config.cmdPrefix;
  const body   = extractBody(msg);

  if (!body || !body.startsWith(prefix)) return null;

  const withoutPrefix = body.slice(prefix.length).trim();
  if (!withoutPrefix) return null;

  const parts   = withoutPrefix.split(/\s+/);
  const command = parts[0].toLowerCase();
  const args    = parts.slice(1);

  return { command, args, body };
}

/** Buka wrapper pesan WhatsApp (ephemeral, viewOnce, documentWithCaption) */
function unwrapMessageContent(message) {
  let cur = message;
  for (let i = 0; i < 6 && cur && typeof cur === 'object'; i += 1) {
    const next =
      cur.ephemeralMessage?.message ||
      cur.viewOnceMessage?.message ||
      cur.viewOnceMessageV2?.message ||
      cur.viewOnceMessageV2Extension?.message ||
      cur.documentWithCaptionMessage?.message ||
      cur.editedMessage?.message;
    if (!next) break;
    cur = next;
  }
  return cur;
}

/** Ambil teks isi pesan dari berbagai tipe pesan */
export function extractBody(msg) {
  const m = unwrapMessageContent(msg?.message);
  if (!m) return '';

  return (
    m.conversation ||
    m.extendedTextMessage?.text ||
    m.imageMessage?.caption ||
    m.videoMessage?.caption ||
    m.documentMessage?.caption ||
    m.audioMessage?.caption ||
    ''
  );
}

/** JID pengirim (mendukung pesan di grup: participant) */
export function getSenderJid(msg) {
  return msg.key?.participant || msg.key?.remoteJid || null;
}

/** JID chat (grup atau pribadi) */
export function getChatJid(msg) {
  return msg.key?.remoteJid || null;
}

/** Apakah pesan dari grup? */
export function isGroup(jid) {
  return jid?.endsWith('@g.us') ?? false;
}

/**
 * Tipe media dari pesan: 'image' | 'gif' | 'video' | 'audio' | null
 */
export function getMediaType(msg) {
  const m = unwrapMessageContent(msg?.message);
  if (!m) return null;

  if (m.imageMessage) {
    const mime = m.imageMessage.mimetype || '';
    return mime === 'image/gif' ? 'gif' : 'image';
  }

  if (m.videoMessage) {
    if (m.videoMessage.gifPlayback) return 'gif';
    return 'video';
  }

  if (m.audioMessage) {
    return 'audio';
  }

  if (m.documentMessage) {
    const mime = m.documentMessage.mimetype || '';
    if (AUDIO_MIME_TYPES.has(mime) || mime.startsWith('audio/')) return 'audio';
    if (VISUAL_MIME_TYPES.has(mime)) return mime.startsWith('video/') ? 'video' : 'image';
  }

  return null;
}

/** Ambil pesan yang di-quote (jika ada) */
export function getQuotedMessage(msg) {
  const m = unwrapMessageContent(msg?.message);
  if (!m) return null;

  // contextInfo ada di berbagai tipe pesan
  const contextInfo =
    m.extendedTextMessage?.contextInfo ||
    m.imageMessage?.contextInfo        ||
    m.videoMessage?.contextInfo        ||
    m.audioMessage?.contextInfo        ||
    m.documentMessage?.contextInfo;

  if (!contextInfo?.quotedMessage) return null;

  return {
    message: contextInfo.quotedMessage,
    key: {
      id:        contextInfo.stanzaId,
      remoteJid: msg.key.remoteJid,
      fromMe:    false,
      participant: contextInfo.participant,
    },
  };
}

/** Sensor nomor telepon untuk log */
export function maskJid(jid) {
  if (!jid || typeof jid !== 'string') return 'unknown';
  const num = jid.replace('@s.whatsapp.net', '').replace('@g.us', '');
  if (num.length > 8) return num.slice(0, 5) + '***' + num.slice(-2);
  return '***';
}
