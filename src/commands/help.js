// src/commands/help.js
// Perintah .help — Tampilkan panduan pemakaian bot

import { reply }         from '../utils/reply.js';
import { config }        from '../utils/config.js';
import { getQueueStats } from '../queue/jobQueue.js';
import { isAdmin }       from './admin.js';

export async function handleHelpCommand(sock, msg, { senderJid }) {
  const p       = config.cmdPrefix;
  const stats   = getQueueStats();
  const admin   = await isAdmin(sock, msg, senderJid);

  const helpText =
`🎭 *Bot WhatsApp Stiker Bersuara by Dwi*

━━━━━━━━━━━━━━━━━━━━━━
📌 *PERINTAH UTAMA*
━━━━━━━━━━━━━━━━━━━━━━

🖼️ *${p}s*
Buat stiker biasa (tanpa suara) dari gambar/GIF/video.
→ Kirim media dengan caption \`${p}s\`
→ (Opsional) Tambahkan teks: \`${p}s Teks di sini\`
→ Atau balas media dengan \`${p}s\`

▶️ *${p}ss*
Buat stiker bersuara dari video.
Audio diambil otomatis dari video.
→ Kirim video dengan caption \`${p}ss\`
→ (Opsional) Tambahkan teks: \`${p}ss Teks di sini\`
→ Atau balas pesan video dengan \`${p}ss\`

🎵 *${p}ssuara*
Buat stiker bersuara dari gambar/GIF/video + audiomu.
→ Kirim media dengan caption \`${p}ssuara\`
→ (Opsional) Tambahkan teks: \`${p}ssuara Teks di sini\`
→ Lalu kirim voice note atau file audio

⬇️ *${p}unduh*
Unduh video TikTok (tanpa watermark) atau YouTube.
→ \`${p}unduh <link TikTok / YouTube>\`
→ Atau balas pesan berisi link dengan \`${p}unduh\`

🚫 *${p}batal*
Batalkan sesi \`${p}ssuara\` yang sedang aktif.

ℹ️ *${p}help*  —  Tampilkan panduan ini.
🏓 *${p}ping*  —  Cek bot aktif.

━━━━━━━━━━━━━━━━━━━━━━
📋 *FORMAT YANG DIDUKUNG*
━━━━━━━━━━━━━━━━━━━━━━

📸 Visual: JPG, PNG, WebP, GIF, MP4, MOV, WebM
🎵 Audio:  MP3, M4A, OGG, WAV, voice note WhatsApp

━━━━━━━━━━━━━━━━━━━━━━
⚙️ *BATAS PEMAKAIAN*
━━━━━━━━━━━━━━━━━━━━━━

• Maks. ${config.rateLimitPerMin} permintaan per menit
• Maks. ${config.rateLimitPerHour} permintaan per jam
• Ukuran file stiker maks. ${config.maxFileMb} MB
• Ukuran unduhan video maks. ${config.maxDownloadMb} MB
• Durasi audio yang diambil: ${config.maxAudioSeconds} detik
• Waktu tunggu audio Mode B: ${config.sessionAudioWaitSec} detik

━━━━━━━━━━━━━━━━━━━━━━
🔒 *PRIVASI*
━━━━━━━━━━━━━━━━━━━━━━

Media yang kamu kirim *tidak disimpan*.
File dihapus segera setelah diproses.
Hubungi admin untuk permintaan penghapusan data.${admin ? `

━━━━━━━━━━━━━━━━━━━━━━
👑 *PERINTAH KHUSUS & ADMIN*
━━━━━━━━━━━━━━━━━━━━━━

🏷️ *${p}wm*
Ganti watermark stiker menjadi WM bot (${config.packName} • ${config.publisher}).
→ Balas stiker dengan \`${p}wm\`

📢 *${p}setsaluran*
Atur, cek, atau hapus saluran WhatsApp tujuan.
→ \`${p}setsaluran\` — cek saluran aktif
→ \`${p}setsaluran <link / ID saluran>\` — simpan saluran
→ \`${p}setsaluran hapus\` — hapus pengaturan

📤 *${p}kirims* / *${p}ssaluran*
Kirim stiker bersuara ke saluran aktif (otomatis memakai WM bot).
→ Balas stiker bersuara dengan \`${p}kirims\`
→ Atau kirim/balas video dengan \`${p}ssaluran [teks opsional]\`

🚫 *${p}block* \`<nomor>\`
Blokir pengguna (contoh: \`${p}block 628123456789\`).

✅ *${p}unblock* \`<nomor>\`
Buka blokir pengguna.

📊 *${p}stats*
Tampilkan statistik job, antrean, jumlah blokir, & memori.

💡 *Alias perintah:* \`${p}stiker\` / \`${p}sticker\` (=${p}s), \`${p}bantuan\` (=${p}help), \`${p}cancel\` (=${p}batal)` : ''}

━━━━━━━━━━━━━━━━━━━━━━
📊 Antrean: ${stats.size} menunggu · ${stats.pending} diproses`;

  await reply(sock, msg, helpText);
}
