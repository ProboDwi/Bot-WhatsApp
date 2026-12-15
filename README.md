# Bot WhatsApp Stiker Bersuara

Bot WhatsApp berbasis Node.js untuk mengubah gambar, GIF, dan video menjadi stiker. Bot mendukung stiker biasa maupun stiker bersuara yang menyimpan audio pada pesan WhatsApp.

Project ini menggunakan **Baileys** untuk terhubung ke WhatsApp Web dan **wa-sound-sticker** untuk membuat serta mengirim stiker bersuara dengan codec/protobuf tambahan.

## Fitur Utama

- **Stiker biasa** (`.s`) dari gambar, GIF, atau video, dengan teks opsional.
- **Stiker bersuara dari video** (`.ss`) menggunakan audio asli dari video.
- **Stiker bersuara dari visual + audio** (`.ssuara`) dari gambar, GIF, atau video, lalu menerima voice note/file audio pengguna.
- **Ganti watermark** (`.wm`) pada stiker biasa maupun stiker bersuara.
- **Unduh media** (`.unduh`) dari link TikTok atau YouTube.
- **Kirim ke Saluran WhatsApp** (`.setsaluran`, `.kirims`, `.ssaluran`) untuk admin.
- **Admin** (`.block`, `.unblock`, `.stats`) untuk mengelola pengguna dan melihat statistik.
- **Rate limit**, antrean pekerjaan, reconnect otomatis, serta logging dengan sensor nomor.

Perintah dapat menggunakan awalan yang dikonfigurasi melalui `CMD_PREFIX`; nilai bawaan adalah `.`. Alias yang tersedia antara lain `.stiker`/`.sticker` untuk `.s`, `.bantuan` untuk `.help`, dan `.cancel` untuk `.batal`.

## Teknologi yang Digunakan

| Teknologi | Peran |
|---|---|
| Node.js 20+ | Runtime aplikasi dan ESM (`"type": "module"`) |
| Baileys 7 | Koneksi WhatsApp Web, autentikasi multi-file, download/upload media, dan event pesan |
| wa-sound-sticker | Konversi visual/audio, metadata EXIF stiker, codec audio sticker, dan pengiriman stiker bersuara |
| ffmpeg | Ekstraksi audio, konversi Ogg/Opus, pengambilan frame, dan fallback konversi GIF |
| Sharp | Resize dan kompresi gambar/WebP |
| better-sqlite3 | Penyimpanan blokir, statistik, pengaturan saluran, dan cache stiker bersuara |
| p-queue | Antrean dengan batas konkurensi serta timeout pekerjaan |
| Pino | Logging terstruktur dengan output yang lebih mudah dibaca |
| dotenv | Pembacaan konfigurasi dari `.env` |
| yt-dlp | Unduhan YouTube dan fallback unduhan TikTok |
| Docker / Alpine / Tini | Deployment container, proses init, dan penanganan sinyal |

Project juga menjalankan `scripts/postinstall.js` setelah instalasi untuk menyesuaikan patch pada `wa-sound-sticker` dan Baileys, terutama untuk dukungan Saluran WhatsApp.

## Cara Kerja

1. `index.js` menyiapkan direktori sementara, database SQLite, dan koneksi WhatsApp.
2. `src/core/connection.js` membuat socket Baileys, memasang codec sound sticker, dan menangani QR/reconnect.
3. `src/core/eventHandler.js` menerima pesan, memeriksa blokir/rate limit, lalu meneruskan perintah ke handler.
4. Handler media mengunduh file dari WhatsApp, memvalidasi tipe dan ukuran, lalu menyimpan file sementara.
5. Pekerjaan berat dijalankan melalui antrean `p-queue`.
6. `wa-sound-sticker` mengonversi dan mengirim stiker, sementara ffmpeg/Sharp menangani proses media pendukung.
7. File sementara dibersihkan setelah proses selesai atau timeout.

## Struktur Project

```text
.
├── index.js                 # Entry point aplikasi
├── src/
│   ├── commands/            # Handler perintah WhatsApp
│   ├── core/                # Koneksi, parser, routing, dan rate limit
│   ├── queue/               # Antrean p-queue
│   ├── services/            # Media, stiker, teks, dan video downloader
│   ├── store/               # SQLite dan cache metadata
│   └── utils/               # Konfigurasi, logger, reply, dan file sementara
├── scripts/postinstall.js   # Patch dependensi setelah npm install
├── data/                    # Sesi WhatsApp dan database SQLite
├── tmp/                     # File media sementara
├── Dockerfile
├── docker-compose.yml
└── .env.example
```

## Persyaratan

### Menjalankan secara lokal

- Node.js **20 atau lebih baru**
- npm
- ffmpeg tersedia pada `PATH`
- yt-dlp tersedia pada `PATH` untuk fitur `.unduh`
- Akun WhatsApp khusus bot

Periksa ffmpeg:

```bash
ffmpeg -version
```

Periksa yt-dlp:

```bash
yt-dlp --version
```

### Menjalankan dengan Docker

- Docker
- Docker Compose

> Image Docker saat ini menyediakan Node.js, ffmpeg, libvips, dan Tini. Jika membutuhkan `.unduh` YouTube, pastikan `yt-dlp` tersedia pada image atau tambahkan paket tersebut pada `Dockerfile`.

## Instalasi Lokal

```bash
git clone <repo-url>
cd bot-wa-sticker-audio
npm install
cp .env.example .env
```

Edit `.env` sesuai kebutuhan. Contoh konfigurasi:

```env
CMD_PREFIX=.
ADMINS=628123456789,628987654321
MAX_FILE_MB=10
MAX_DOWNLOAD_MB=50
MAX_AUDIO_SECONDS=5
RATE_LIMIT_PER_MIN=5
RATE_LIMIT_PER_HOUR=30
QUEUE_CONCURRENCY=2
JOB_TIMEOUT_SEC=30
SESSION_AUDIO_WAIT_SEC=60
PACK_NAME=Stiker Bersuara
PUBLISHER=@bot
DATA_DIR=./data
TMP_DIR=./tmp
NODE_ENV=development
```

Konfigurasi lengkap dan penjelasannya tersedia di `.env.example`.

### Menjalankan

```bash
npm start
```

Untuk mode development dengan watch:

```bash
npm run dev
```

Saat pertama dijalankan, QR code akan muncul di terminal. Scan melalui **WhatsApp → Linked Devices → Link a Device**.

### Menjalankan dengan PM2

```bash
npm install -g pm2
npm run pm2
pm2 save
pm2 startup
```

## Menjalankan dengan Docker

```bash
docker compose up -d --build
docker compose logs -f
```

Untuk melihat QR code, jalankan `docker compose logs -f` dan scan QR yang ditampilkan.

Untuk menghentikan:

```bash
docker compose down
```

Folder `data/` digunakan sebagai volume agar sesi WhatsApp dan database tetap tersimpan. Jangan hapus folder ini jika tidak ingin melakukan pairing ulang.

## Penggunaan Perintah

| Perintah | Fungsi |
|---|---|
| `.s` | Stiker biasa dari gambar/GIF/video |
| `.ss` | Stiker bersuara dari video, memakai audio asli video |
| `.ssuara` | Stiker bersuara dari visual, lalu kirim voice note/file audio |
| `.batal` | Membatalkan sesi `.ssuara` yang aktif |
| `.wm` | Mengganti watermark stiker yang dibalas |
| `.unduh <link>` | Mengunduh video TikTok atau YouTube |
| `.help` | Menampilkan bantuan |
| `.ping` | Mengecek bot aktif |
| `.block <nomor>` | Memblokir pengguna (admin) |
| `.unblock <nomor>` | Membuka blokir pengguna (admin) |
| `.stats` | Menampilkan statistik bot (admin) |
| `.setsaluran <link>` | Menyimpan Saluran WhatsApp tujuan (admin) |
| `.kirims` | Mengirim stiker yang dibalas ke Saluran (admin) |
| `.ssaluran` | Membuat stiker dari video lalu mengirimnya ke Saluran (admin) |

Contoh:

```text
.s
.s Teks pada stiker
.ss
.ssuara Teks pada stiker
.unduh https://youtu.be/xxxx
.wm
```

Untuk perintah yang membutuhkan media, kirim media dengan caption perintah atau balas media tersebut menggunakan perintah.

## Detail Pemrosesan Media

- Visual dikonversi ke WebP dengan ukuran target 512×512.
- Gambar statis diproses oleh Sharp.
- GIF diproses dengan Sharp dan memiliki fallback ffmpeg.
- Video menggunakan frame pertama untuk stiker statis.
- Audio dikonversi menjadi Ogg/Opus mono 48 kHz, maksimal durasi sesuai `MAX_AUDIO_SECONDS`.
- File sementara dibersihkan setelah job selesai.

## Keamanan dan Data

- `data/auth/` berisi kredensial WhatsApp dan tidak boleh dibagikan atau dimasukkan ke repository.
- `.env` berisi konfigurasi lokal dan dikecualikan oleh `.gitignore`.
- Nomor telepon disensor pada log.
- Validasi media menggunakan magic bytes.
- ffmpeg dijalankan melalui array argumen, bukan string shell.
- Database SQLite disimpan di `data/bot.db` dan menggunakan WAL mode.

## Batasan dan Catatan

- Bot menggunakan Baileys, library tidak resmi yang tidak berafiliasi dengan WhatsApp.
- Penggunaan nomor khusus bot sangat disarankan karena ada risiko pembatasan atau pemblokiran akun.
- Dukungan stiker bersuara bergantung pada format/protobuf yang diterima WhatsApp saat ini.
- `.unduh` bergantung pada layanan TikWM untuk TikTok dan `yt-dlp` untuk YouTube/fallback.
- Kinerja konversi bergantung pada CPU, ukuran media, dan batas konkurensi.

## Lisensi

MIT
