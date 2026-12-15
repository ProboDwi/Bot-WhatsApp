#!/usr/bin/env node
// scripts/postinstall.js
// 1. Patch wa-sound-sticker: naikkan DEFAULT_MAX_DURATION_SEC sesuai MAX_AUDIO_SECONDS di .env
// 2. Patch @whiskeysockets/baileys@7.0.0: perbaiki pengiriman media ke Saluran (@newsletter)
//    (NEWSLETTER_MEDIA_PATH_MAP + parameter newsletter pada upload + attrs: extraAttrs di plaintext)
// Dijalankan otomatis setelah npm install

import { readFileSync, writeFileSync, existsSync } from 'fs';
import { resolve, dirname } from 'path';
import { fileURLToPath } from 'url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const root = resolve(__dirname, '..');

function patchFile(relPath, label, applyFn) {
  const fullPath = resolve(root, relPath);
  if (!existsSync(fullPath)) {
    console.log(`[postinstall] ${relPath} tidak ditemukan, skip.`);
    return;
  }
  const original = readFileSync(fullPath, 'utf8');
  const updated = applyFn(original);
  if (updated === original) {
    console.log(`[postinstall] ${label}: sudah sesuai, skip.`);
    return;
  }
  writeFileSync(fullPath, updated, 'utf8');
  console.log(`[postinstall] ✅ ${label}`);
}

// ─── 1. Patch wa-sound-sticker DEFAULT_MAX_DURATION_SEC ──────────────────────
let maxSec = 20;
const envPath = resolve(root, '.env');
if (existsSync(envPath)) {
  const envContent = readFileSync(envPath, 'utf8');
  const match = envContent.match(/^MAX_AUDIO_SECONDS\s*=\s*(\d+)/m);
  if (match) maxSec = parseInt(match[1], 10);
}

patchFile('node_modules/wa-sound-sticker/src/media.js', `DEFAULT_MAX_DURATION_SEC → ${maxSec} detik + preset kompresi video panjang`, (content) => {
  let next = content.replace(
    /^export const DEFAULT_MAX_DURATION_SEC\s*=\s*\d+;/m,
    `export const DEFAULT_MAX_DURATION_SEC = ${maxSec};`
  );

  // Tambahkan preset kompresi bertahap tambahan agar video 25s padat tetap muat <= cap
  next = next.replace(
    /const presets = \[\s*\[512, 15, 72\],\s*\[512, 12, 55\],\s*\[384, 12, 50\],\s*\[320, 10, 40\],\s*\[256, 8, 30\],\s*\];/,
    `const presets = [\n` +
    `      [512, 15, 72],\n` +
    `      [512, 12, 55],\n` +
    `      [384, 12, 50],\n` +
    `      [320, 10, 40],\n` +
    `      [256, 8, 30],\n` +
    `      [256, 6, 22],\n` +
    `      [224, 6, 18],\n` +
    `      [192, 6, 15],\n` +
    `      [160, 5, 12],\n` +
    `      [128, 4, 10],\n` +
    `    ];`
  );

  // Jangan berhenti dini di side === 256; lanjutkan sampai ukuran <= cap atau preset terakhir
  next = next.replace(
    /for \(const \[side, fps, q\] of presets\) \{([\s\S]*?)if \(withExif\.length <= cap \|\| side === 256\) \{/,
    `for (let i = 0; i < presets.length; i += 1) {\n        const [side, fps, q] = presets[i];\n        const isLast = i === presets.length - 1;$1if (withExif.length <= cap || isLast) {`
  );

  return next;
});

// ─── 2. Patch Baileys Newsletter Media (PR #2657) ────────────────────────────

// 2a. Defaults/index.js: tambahkan NEWSLETTER_MEDIA_PATH_MAP
patchFile('node_modules/@whiskeysockets/baileys/lib/Defaults/index.js', 'Baileys Defaults: NEWSLETTER_MEDIA_PATH_MAP', (content) => {
  if (content.includes('NEWSLETTER_MEDIA_PATH_MAP')) return content;
  return content.replace(
    /(export const MEDIA_PATH_MAP = \{[\s\S]*?\};)/,
    `$1\nexport const NEWSLETTER_MEDIA_PATH_MAP = {\n` +
    `    image: '/newsletter/newsletter-image',\n` +
    `    video: '/newsletter/newsletter-video',\n` +
    `    document: '/newsletter/newsletter-document',\n` +
    `    audio: '/newsletter/newsletter-audio',\n` +
    `    sticker: '/newsletter/newsletter-image',\n` +
    `    'thumbnail-link': '/newsletter/newsletter-thumbnail-link'\n` +
    `};`
  );
});

// 2b. Utils/messages.js: kirim flag newsletter: isNewsletter saat upload media
patchFile('node_modules/@whiskeysockets/baileys/lib/Utils/messages.js', 'Baileys Utils/messages: pass newsletter flag to upload', (content) => {
  if (content.includes('newsletter: isNewsletter')) return content;
  return content.replace(
    /(const \{ mediaUrl, directPath \} = await options\.upload\(filePath, \{\s*fileEncSha256B64: fileSha256B64,\s*mediaType: mediaType,\s*timeoutMs: options\.mediaUploadTimeoutMs)(\s*\}\);)/,
    `$1,\n            newsletter: isNewsletter$2`
  );
});

// 2c. Utils/messages-media.js: pakai NEWSLETTER_MEDIA_PATH_MAP jika newsletter=true
patchFile('node_modules/@whiskeysockets/baileys/lib/Utils/messages-media.js', 'Baileys Utils/messages-media: use NEWSLETTER_MEDIA_PATH_MAP', (content) => {
  let next = content;
  if (!next.includes('NEWSLETTER_MEDIA_PATH_MAP')) {
    next = next.replace(
      "import { DEFAULT_ORIGIN, MEDIA_HKDF_KEY_MAPPING, MEDIA_PATH_MAP } from '../Defaults/index.js';",
      "import { DEFAULT_ORIGIN, MEDIA_HKDF_KEY_MAPPING, MEDIA_PATH_MAP, NEWSLETTER_MEDIA_PATH_MAP } from '../Defaults/index.js';"
    );
  }
  next = next.replace(
    'return async (filePath, { mediaType, fileEncSha256B64, timeoutMs }) => {',
    'return async (filePath, { mediaType, fileEncSha256B64, timeoutMs, newsletter }) => {'
  );
  next = next.replace(
    'const url = `https://${hostname}${MEDIA_PATH_MAP[mediaType]}/${fileEncSha256B64}?auth=${auth}&token=${fileEncSha256B64}`;',
    'const pathPrefix = newsletter ? (NEWSLETTER_MEDIA_PATH_MAP[mediaType] || MEDIA_PATH_MAP[mediaType]) : MEDIA_PATH_MAP[mediaType];\n            const url = `https://${hostname}${pathPrefix}/${fileEncSha256B64}?auth=${auth}&token=${fileEncSha256B64}`;'
  );
  return next;
});

// 2d. Socket/messages-send.js: sertakan extraAttrs (mediatype) pada node <plaintext> untuk newsletter
patchFile('node_modules/@whiskeysockets/baileys/lib/Socket/messages-send.js', 'Baileys Socket/messages-send: attach extraAttrs on plaintext', (content) => {
  return content.replace(
    /(\s*if \(isNewsletter\) \{[\s\S]*?binaryNodeContent\.push\(\{\s*tag: 'plaintext',\s*attrs: )\{\}(,\s*content: bytes\s*\}\);)/,
    '$1extraAttrs$2'
  );
});
