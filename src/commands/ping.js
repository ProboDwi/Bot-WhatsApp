// src/commands/ping.js
// Perintah .ping — Cek bot aktif dan tampilkan info singkat

import { reply }         from '../utils/reply.js';
import { getQueueStats } from '../queue/jobQueue.js';

export async function handlePingCommand(sock, msg) {
  const stats   = getQueueStats();
  const uptime  = formatUptime(process.uptime());
  const memMb   = Math.round(process.memoryUsage().rss / 1024 / 1024);

  await reply(sock, msg,
    `🏓 *Pong!* Bot aktif.\n\n` +
    `⏱️ Uptime : ${uptime}\n` +
    `💾 Memori : ${memMb} MB\n` +
    `📊 Antrean: ${stats.size} menunggu · ${stats.pending} diproses`
  );
}

function formatUptime(seconds) {
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = Math.floor(seconds % 60);
  const parts = [];
  if (h > 0) parts.push(`${h} jam`);
  if (m > 0) parts.push(`${m} menit`);
  parts.push(`${s} detik`);
  return parts.join(' ');
}
