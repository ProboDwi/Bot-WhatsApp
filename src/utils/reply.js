// src/utils/reply.js
// Helper untuk membalas pesan WhatsApp

/**
 * Balas pesan dengan teks, sebagai quoted reply ke pesan asli
 * @param {object} sock  - Baileys socket
 * @param {object} msg   - Pesan asli yang dibalas
 * @param {string} text  - Teks balasan
 */
export async function reply(sock, msg, text) {
  try {
    await sock.sendMessage(msg.key.remoteJid, { text }, { quoted: msg });
  } catch (err) {
    // Retry sekali jika pengiriman gagal
    try {
      await new Promise(r => setTimeout(r, 1000));
      await sock.sendMessage(msg.key.remoteJid, { text }, { quoted: msg });
    } catch {
      // Abaikan jika retry juga gagal
    }
  }
}

/**
 * Kirim pesan teks biasa ke chat tanpa quote
 * @param {object} sock
 * @param {string} jid
 * @param {string} text
 */
export async function send(sock, jid, text) {
  try {
    await sock.sendMessage(jid, { text });
  } catch {
    // Abaikan
  }
}
