// src/commands/batal.js
// Perintah .batal — Batalkan sesi Mode B yang sedang aktif

import { reply }         from '../utils/reply.js';
import { cancelSession } from './ssuara.js';

export async function handleBatalCommand(sock, msg, { chatJid, senderJid }) {
  const cancelled = await cancelSession(chatJid, senderJid);

  if (cancelled) {
    await reply(sock, msg, '✅ Sesi dibatalkan. File sementara dihapus.');
  } else {
    await reply(sock, msg, 'ℹ️ Tidak ada sesi aktif yang bisa dibatalkan.');
  }
}
