// src/core/connection.js
// Koneksi WhatsApp via Baileys dengan reconnect otomatis dan backoff eksponensial

import makeWASocket, {
  DisconnectReason,
  useMultiFileAuthState,
  fetchLatestBaileysVersion,
  fetchLatestWaWebVersion,
  makeCacheableSignalKeyStore,
  proto,
} from '@whiskeysockets/baileys';
import { Boom }                     from '@hapi/boom';
import path                         from 'path';
import { installSoundStickerCodec } from 'wa-sound-sticker';
import { config }                   from '../utils/config.js';
import { logger }                   from '../utils/logger.js';
import { handleMessage }            from './eventHandler.js';
import { send }                     from '../utils/reply.js';

// Patch Baileys proto agar support field 134 (audioStickerMessage)
// WAJIB dipanggil sebelum membuat socket
installSoundStickerCodec(proto);
logger.info('wa-sound-sticker codec terpasang (field 134)');

let sock = null;
let reconnectAttempts = 0;
let hasNotifiedStartup = false;
const MAX_RECONNECT = 10;

/** Mulai koneksi ke WhatsApp */
export async function startConnection() {
  const authDir = path.join(config.dataDir, 'auth');

  const { state, saveCreds } = await useMultiFileAuthState(authDir);

  // Ambil versi WA Web langsung dari web.whatsapp.com agar tidak ditolak server (error 405)
  let versionInfo = await fetchLatestWaWebVersion();
  let versionSource = 'wa-web';
  if (!versionInfo.isLatest) {
    logger.warn({ err: versionInfo.error?.message }, 'Gagal ambil versi WA Web, fallback ke Baileys');
    versionInfo = await fetchLatestBaileysVersion();
    versionSource = 'baileys-repo';
  }
  const { version, isLatest } = versionInfo;

  logger.info({ version, isLatest, source: versionSource }, 'Versi WhatsApp Web');

  sock = makeWASocket({
    version,
    auth: {
      creds: state.creds,
      keys: makeCacheableSignalKeyStore(state.keys, logger.child({ module: 'signal' })),
    },
    logger: logger.child({ module: 'baileys' }),
    printQRInTerminal: false,
    browser: ['Bot Stiker Bersuara', 'Chrome', '120.0.0'],
    // Jangan ambil riwayat pesan — hemat memori
    getMessage: async () => ({ conversation: '' }),
    // Nonaktifkan retry otomatis Baileys — kita handle sendiri
    retryRequestDelayMs: 0,
  });

  // Simpan kredensial setiap kali berubah
  sock.ev.on('creds.update', saveCreds);

  // Handler update koneksi
  sock.ev.on('connection.update', async (update) => {
    const { connection, lastDisconnect, qr, pairingCode } = update;

    if (qr) {
      logger.info('📱 Scan QR Code berikut dengan WhatsApp kamu:');
      // Print QR ke terminal secara manual (Baileys rc14 tidak auto-print lagi)
      const { default: qrcodeTerm } = await import('qrcode-terminal');
      qrcodeTerm.generate(qr, { small: true });
      console.log('\n👆 Buka WhatsApp → Linked Devices → Link a Device → Scan QR di atas\n');
    }

    if (pairingCode) {
      logger.info({ pairingCode }, '🔑 Pairing code (jika pakai link device via nomor)');
    }

    if (connection === 'connecting') {
      logger.info('🔄 Menyambungkan ke WhatsApp...');
    }

    if (connection === 'open') {
      reconnectAttempts = 0;
      logger.info('✅ Terhubung ke WhatsApp!');
      if (!hasNotifiedStartup) {
        hasNotifiedStartup = true;
        await notifyAdmins('✅ Bot Stiker Bersuara terhubung dan siap digunakan.');
      }
    }

    if (connection === 'close') {
      const statusCode = new Boom(lastDisconnect?.error)?.output?.statusCode;
      logger.warn({ statusCode, attempt: reconnectAttempts }, 'Koneksi terputus');

      // Logout — jangan reconnect, hentikan proses
      if (statusCode === DisconnectReason.loggedOut) {
        logger.error(
          'Bot logout dari WhatsApp! Hapus folder data/auth dan jalankan ulang untuk scan QR baru.'
        );
        await notifyAdmins('⚠️ Bot logout! Hapus folder data/auth dan jalankan ulang.').catch(() => {});
        process.exit(1);
      }

      // Reconnect dengan backoff eksponensial
      if (reconnectAttempts < MAX_RECONNECT) {
        reconnectAttempts++;
        const delay = Math.min(1000 * Math.pow(2, reconnectAttempts), 30_000);
        logger.info({ attempt: reconnectAttempts, delaySec: delay / 1000 }, 'Reconnecting...');
        await sleep(delay);
        await startConnection();
      } else {
        logger.fatal('Gagal reconnect setelah banyak percobaan. Bot berhenti.');
        process.exit(1);
      }
    }
  });

  // Handler pesan masuk
  sock.ev.on('messages.upsert', async ({ messages, type }) => {
    // Hanya proses notifikasi pesan baru
    if (type !== 'notify') return;

    for (const msg of messages) {
      // Abaikan pesan dari bot sendiri
      if (msg.key.fromMe) continue;
      // Abaikan pesan kosong
      if (!msg.message) continue;

      await handleMessage(sock, msg).catch(err => {
        logger.error({ err }, 'Error tidak tertangani di handleMessage');
      });
    }
  });

  return sock;
}

/** Kirim notifikasi teks ke semua admin */
async function notifyAdmins(text) {
  if (!sock || config.admins.length === 0) return;
  for (const admin of config.admins) {
    const jid = admin.includes('@') ? admin : `${admin}@s.whatsapp.net`;
    await send(sock, jid, text).catch(() => {});
  }
}

/** Ambil instance socket yang sedang aktif */
export function getSock() {
  return sock;
}

function sleep(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}
