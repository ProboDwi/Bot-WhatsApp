// src/services/mediaValidator.js
// Validasi file media berdasarkan magic bytes (bukan hanya ekstensi/mimetype klaim klien)

import { fileTypeFromBuffer } from 'file-type';
import { config }             from '../utils/config.js';

// MIME types visual yang didukung
const SUPPORTED_VISUAL = new Set([
  'image/jpeg', 'image/png', 'image/webp', 'image/gif',
  'video/mp4', 'video/quicktime', 'video/webm', 'video/3gpp',
]);

// MIME types audio yang didukung
const SUPPORTED_AUDIO = new Set([
  'audio/mpeg',  // MP3
  'audio/mp4',   // M4A/AAC
  'audio/ogg',   // OGG / voice note WhatsApp
  'audio/wav',
  'audio/x-wav',
  'audio/webm',
  'audio/opus',
  'audio/aac',
  'audio/flac',
]);

const MAX_BYTES_VISUAL = config.maxFileMb * 1024 * 1024;
const MAX_BYTES_AUDIO  = config.maxFileMb * 1024 * 1024;

/**
 * Validasi buffer visual (gambar/GIF/video)
 * @returns {{ valid: boolean, mime?: string, ext?: string, error?: string }}
 */
export async function validateVisualBuffer(buffer) {
  if (!buffer || buffer.length === 0) {
    return { valid: false, error: 'File kosong.' };
  }

  if (buffer.length > MAX_BYTES_VISUAL) {
    return {
      valid: false,
      error: `Ukuran file (${(buffer.length / 1024 / 1024).toFixed(1)} MB) melebihi batas ${config.maxFileMb} MB.`,
    };
  }

  // Deteksi tipe dari magic bytes
  const type = await fileTypeFromBuffer(buffer);

  if (!type) {
    return { valid: false, error: 'Format file tidak dapat dideteksi.' };
  }

  // Izinkan OGG yang dikirim sebagai video oleh klien tertentu
  const mime = type.mime;

  if (!SUPPORTED_VISUAL.has(mime)) {
    return {
      valid: false,
      error: `Format *${type.ext?.toUpperCase() || mime}* tidak didukung.\n` +
             `Format yang diterima: JPG, PNG, WebP, GIF, MP4, MOV, WebM.`,
    };
  }

  return { valid: true, mime, ext: type.ext };
}

/**
 * Validasi buffer audio
 * @returns {{ valid: boolean, mime?: string, ext?: string, error?: string }}
 */
export async function validateAudioBuffer(buffer) {
  if (!buffer || buffer.length === 0) {
    return { valid: false, error: 'File audio kosong.' };
  }

  if (buffer.length > MAX_BYTES_AUDIO) {
    return {
      valid: false,
      error: `Ukuran audio (${(buffer.length / 1024 / 1024).toFixed(1)} MB) melebihi batas ${config.maxFileMb} MB.`,
    };
  }

  const type = await fileTypeFromBuffer(buffer);
  const mime = type?.mime || '';

  // Voice note WhatsApp biasanya terdeteksi sebagai audio/ogg
  // Beberapa klien mungkin mengirim dengan mimetype berbeda
  const isAudio = SUPPORTED_AUDIO.has(mime) || mime.startsWith('audio/');

  if (!isAudio) {
    return {
      valid: false,
      error: `Format audio *${type?.ext?.toUpperCase() || 'tidak dikenal'}* tidak didukung.\n` +
             `Format yang diterima: MP3, M4A, OGG, WAV, voice note WhatsApp.`,
    };
  }

  return { valid: true, mime, ext: type?.ext || 'ogg' };
}
