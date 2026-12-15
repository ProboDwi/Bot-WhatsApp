// src/services/audioConverter.js
// Konversi audio ke Ogg/Opus mono 48 kHz menggunakan ffmpeg
// PENTING: Buang cover art/stream non-audio (-vn -map 0:a:0)
// agar tidak ada cover art yang membuat pemutaran gagal secara diam-diam

import { spawn }          from 'child_process';
import { promises as fs } from 'fs';
import { logger }         from '../utils/logger.js';
import { config }         from '../utils/config.js';

const OPUS_SAMPLE_RATE  = 48000;
const OPUS_CHANNELS     = 1;        // mono
const OPUS_BITRATE      = '64k';
const MAX_AUDIO_BYTES   = 950 * 1024; // 950 KB (batas library wa-sound-sticker)

/**
 * Ekstrak audio dari video dan konversi ke Ogg/Opus
 * @param {string} videoPath  - Path file video sumber
 * @param {string} outputPath - Path output .ogg
 * @param {object} opts
 * @param {number} opts.maxSeconds - Durasi maksimum (default dari config)
 * @returns {Promise<{ success: boolean, error?: string }>}
 */
export async function extractAudioFromVideo(videoPath, outputPath, opts = {}) {
  const maxSec = opts.maxSeconds ?? config.maxAudioSeconds;

  // -vn: hapus stream video
  // -map 0:a:0: ambil hanya audio stream pertama (hindari cover art)
  const args = buildFfmpegArgs(videoPath, outputPath, maxSec, {
    noVideoStream: true,
    mapFirstAudio: true,
  });

  return runFfmpeg(args, outputPath, 'ekstrak audio video');
}

/**
 * Konversi file audio ke Ogg/Opus (MP3, M4A, WAV, voice note, dll)
 * @param {string} inputPath  - Path file audio sumber
 * @param {string} outputPath - Path output .ogg
 * @param {object} opts
 * @param {number} opts.maxSeconds - Durasi maksimum
 * @returns {Promise<{ success: boolean, error?: string }>}
 */
export async function convertToOpus(inputPath, outputPath, opts = {}) {
  const maxSec = opts.maxSeconds ?? config.maxAudioSeconds;

  // -vn: hapus cover art yang ikut masuk ke file audio (sangat umum pada MP3)
  const args = buildFfmpegArgs(inputPath, outputPath, maxSec, {
    noVideoStream: true,
    mapFirstAudio: true,
  });

  return runFfmpeg(args, outputPath, 'konversi ke opus');
}

// ─── Helper ──────────────────────────────────────────────────────────────────

function buildFfmpegArgs(inputPath, outputPath, maxSec, { noVideoStream, mapFirstAudio } = {}) {
  const args = [
    '-i', inputPath,
    '-t', String(maxSec),
  ];

  if (noVideoStream) args.push('-vn');
  if (mapFirstAudio) args.push('-map', '0:a:0');

  args.push(
    '-c:a', 'libopus',
    '-b:a', OPUS_BITRATE,
    '-ar', String(OPUS_SAMPLE_RATE),
    '-ac', String(OPUS_CHANNELS),
    '-f',  'ogg',
    '-y',  outputPath
  );

  return args;
}

function runFfmpeg(args, outputPath, operation) {
  return new Promise((resolve) => {
    const proc = spawn('ffmpeg', args);
    let stderr  = '';

    proc.stderr.on('data', d => { stderr += d.toString(); });

    proc.on('close', async (code) => {
      if (code !== 0) {
        // Deteksi "tidak ada audio stream"
        const noAudio =
          stderr.includes('does not contain any stream') ||
          stderr.includes('Output file #0 does not contain any stream') ||
          stderr.includes('no such decoder') ||
          (stderr.includes('Invalid data') && !stderr.includes('output'));

        if (noAudio) {
          logger.debug({ operation }, 'Tidak ada audio stream ditemukan');
          resolve({ success: false, error: 'no_audio' });
          return;
        }

        logger.error({ code, stderr: stderr.slice(-800), operation }, 'ffmpeg gagal');
        resolve({ success: false, error: 'Gagal memproses audio.' });
        return;
      }

      // Verifikasi ukuran hasil
      try {
        const { size } = await fs.stat(outputPath);
        logger.debug({ sizeKb: Math.round(size / 1024), operation }, 'Konversi audio selesai');

        if (size === 0) {
          resolve({ success: false, error: 'no_audio' });
          return;
        }

        if (size > MAX_AUDIO_BYTES) {
          resolve({
            success: false,
            error: `Audio terlalu besar setelah kompresi (${Math.round(size / 1024)} KB > 950 KB).\n` +
                   'Coba potong durasi atau gunakan audio yang lebih pendek.',
          });
          return;
        }

        resolve({ success: true });
      } catch {
        resolve({ success: false, error: 'Gagal membaca file audio hasil konversi.' });
      }
    });

    proc.on('error', (err) => {
      if (err.code === 'ENOENT') {
        resolve({
          success: false,
          error: 'ffmpeg tidak ditemukan. Pastikan ffmpeg terinstal di sistem.',
        });
      } else {
        logger.error({ err, operation }, 'Gagal spawn ffmpeg');
        resolve({ success: false, error: 'Gagal menjalankan konversi audio.' });
      }
    });
  });
}
