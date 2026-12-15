# 🎭 Bot WhatsApp Stiker Bersuara

Bot WhatsApp yang mengubah gambar, GIF, dan video menjadi **stiker bersuara** (*sound sticker*).  
Dibangun di atas [Baileys](https://github.com/WhiskeySockets/Baileys) dan [wa-sound-sticker](https://github.com/alkhrzmy/wa-sound-sticker).

---

## ✨ Fitur

| Perintah | Fungsi |
|---|---|
| `.ss` | Stiker bersuara dari video (audio otomatis diambil) |
| `.ssuara` | Stiker bersuara dari gambar/GIF/video + audio dari pengguna |
| `.batal` | Batalkan sesi `.ssuara` yang aktif |
| `.help` | Tampilkan panduan |
| `.ping` | Cek bot aktif |
| `.block` / `.unblock` | (Admin) Kelola daftar blokir |
| `.stats` | (Admin) Statistik penggunaan |

---

## ⚙️ Prasyarat

- **Node.js** ≥ 20
- **ffmpeg** terinstal di sistem (`ffmpeg -version`)
- Akun WhatsApp yang didedikasikan untuk bot (jangan pakai nomor utama)

---

## 🚀 Instalasi & Menjalankan

### 1. Clone dan install dependensi

```bash
git clone <repo-url>
cd bot-wa-sticker-audio
npm install
```

### 2. Konfigurasi

```bash
cp .env.example .env
# Edit .env sesuai kebutuhan
nano .env
```

Isi wajib di `.env`:

```env
ADMINS=628123456789          # Nomor admin kamu
PACK_NAME=Stiker Bersuara    # Nama paket stiker
PUBLISHER=@nama              # Nama penerbit
```

### 3. Jalankan

```bash
node index.js
```

Scan QR code yang muncul di terminal dengan WhatsApp → Menu → Linked Devices.

### 4. Jalankan di background (PM2)

```bash
npm install -g pm2
npm run pm2
pm2 save
pm2 startup
```

---

## 🐳 Docker

```bash
# Build & jalankan
docker compose up -d

# Lihat log (scan QR di sini)
docker compose logs -f

# Stop
docker compose down
```

> **Penting:** Folder `data/` berisi sesi WhatsApp. Jangan hapus, jangan masukkan ke repo.

---

## 📂 Struktur Proyek

```
├── index.js                # Entry point
├── src/
│   ├── core/
│   │   ├── connection.js   # Koneksi Baileys + reconnect
│   │   ├── eventHandler.js # Router perintah
│   │   ├── commandParser.js# Parse pesan WhatsApp
│   │   └── rateLimiter.js  # Rate limiting per pengguna
│   ├── commands/
│   │   ├── ss.js           # Mode A: .ss (audio dari video)
│   │   ├── ssuara.js       # Mode B: .ssuara (audio dari pengguna)
│   │   ├── help.js         # .help
│   │   ├── ping.js         # .ping
│   │   ├── batal.js        # .batal
│   │   └── admin.js        # .block / .unblock / .stats
│   ├── services/
│   │   ├── mediaValidator.js   # Validasi file (magic bytes)
│   │   ├── visualConverter.js  # → WebP 512x512 (sharp + ffmpeg)
│   │   ├── audioConverter.js   # → Ogg/Opus mono 48kHz (ffmpeg)
│   │   └── stickerSender.js    # Kirim via wa-sound-sticker + Baileys
│   ├── queue/
│   │   └── jobQueue.js         # Antrean p-queue dengan timeout
│   ├── store/
│   │   └── database.js         # SQLite (blokir, statistik)
│   └── utils/
│       ├── config.js           # Konfigurasi dari env vars
│       ├── logger.js           # Logger pino (sensor nomor)
│       ├── tempFiles.js        # Manajemen file sementara
│       └── reply.js            # Helper kirim pesan
├── data/                   # Sesi Baileys + SQLite (gitignored)
├── tmp/                    # File sementara (gitignored)
├── Dockerfile
├── docker-compose.yml
└── .env.example
```

---

## 📋 Spesifikasi Teknis

| Parameter | Nilai |
|---|---|
| Output visual | WebP 512×512 px |
| Output audio | Ogg/Opus · mono · 48 kHz |
| Maks. ukuran audio | 950 KB |
| Maks. ukuran stiker statis | 100 KB |
| Maks. ukuran stiker animasi | 500 KB |
| Mimetype audio | `audio/ogg; codecs=opus` |

---

## ⚠️ Fase 0 — Spike Testing (WAJIB sebelum deploy)

Sebelum menggunakan bot secara penuh, verifikasi:

1. **API wa-sound-sticker** — Periksa `src/services/stickerSender.js` dan sesuaikan signature fungsi dengan versi library yang terinstal.
2. **Batas ukuran WhatsApp** — Konfirmasi batas WebP dan Ogg yang diterima klien untuk stiker bersuara (nilai di PRD adalah asumsi).
3. **Pemutaran audio** — Uji pada Android dan iOS dengan fitur stiker bersuara aktif.
4. **Field protobuf 134** — Pastikan versi Baileys yang dipakai mendukung field ini. Lihat [issue #2932](https://github.com/WhiskeySockets/Baileys/issues/2932).

---

## 🔒 Keamanan

- ffmpeg dijalankan dengan array argumen (bukan string shell) — aman dari injeksi
- Validasi file berdasarkan magic bytes, bukan ekstensi
- File pengguna hanya disimpan di `/tmp` selama pemrosesan
- Nomor telepon di log disensor sebagian
- Folder `data/auth` wajib diproteksi dan tidak boleh masuk ke repo

---

## ⚠️ Disclaimer

Bot ini menggunakan library tidak resmi ([Baileys](https://github.com/WhiskeySockets/Baileys)) yang tidak berafiliasi dengan WhatsApp.  
Gunakan nomor yang didedikasikan khusus untuk bot — **bukan nomor utama** — karena ada risiko pemblokiran akun oleh WhatsApp.

---

## 📄 Lisensi

MIT
