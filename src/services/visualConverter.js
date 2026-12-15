// src/services/visualConverter.js
// Konversi gambar/GIF/video ke WebP 512x512 menggunakan sharp dan ffmpeg
//
// Strategi per tipe:
//   - Gambar (JPG/PNG/WebP) → sharp → static WebP
//   - GIF                   → sharp/ffmpeg → animated WebP
//   - Video (MP4/MOV/WebM)  → ffmpeg extract frame pertama → sharp → static WebP
//     (animated WebP dari video terlalu besar dan seringkali libwebp_anim tidak tersedia)

import { spawn }            from 'child_process';
import { promises as fs }   from 'fs';
import sharp                from 'sharp';
import { logger }           from '../utils/logger.js';

const TARGET_PX          = 512;
const MAX_STATIC_BYTES   = 100 * 1024;   // 100 KB
const MAX_ANIMATED_BYTES = 500 * 1024;   // 500 KB

/**
 * Konversi visual ke WebP 512x512
 * @param {string}  inputPath  - Path file sumber
 * @param {string}  outputPath - Path file output .webp
 * @param {object}  opts
 * @param {boolean} opts.isAnimated - true untuk GIF/video animasi
 * @param {string}  opts.mime       - MIME type file sumber
 * @param {string}  opts.fit        - 'contain' (default) | 'cover'
 * @returns {Promise<{ success: boolean, error?: string }>}
 */
export async function convertToWebP(inputPath, outputPath, opts = {}) {
  const { isAnimated = false, mime = '', fit = 'contain' } = opts;

  try {
    // Video MP4/MOV/WebM → extract frame pertama → static WebP
    if (mime.startsWith('video/') || mime === 'video/mp4') {
      return await convertVideoFrameToWebP(inputPath, outputPath, fit);
    }

    // GIF → animated WebP
    if (mime === 'image/gif' || (isAnimated && !mime.startsWith('video/'))) {
      return await convertAnimatedToWebP(inputPath, outputPath);
    }

    // Gambar statis → static WebP
    return await convertStaticToWebP(inputPath, outputPath, fit);

  } catch (err) {
    logger.error({ err, mime }, 'Error konversi ke WebP');
    return { success: false, error: 'Gagal mengonversi media ke format stiker.' };
  }
}

// ─── Video → Frame pertama → Static WebP ─────────────────────────────────────

async function convertVideoFrameToWebP(videoPath, outputPath, fit = 'contain') {
  const framePath = videoPath + '_frame.jpg';

  try {
    // Ekstrak frame pertama via ffmpeg
    const extractOk = await extractFirstFrame(videoPath, framePath);
    if (!extractOk) {
      return { success: false, error: 'Gagal mengambil frame dari video.' };
    }

    // Konversi frame ke WebP pakai sharp
    return await convertStaticToWebP(framePath, outputPath, fit);
  } finally {
    // Hapus frame sementara
    await fs.unlink(framePath).catch(() => {});
  }
}

function extractFirstFrame(videoPath, framePath) {
  return new Promise((resolve) => {
    const args = [
      '-i',       videoPath,
      '-vf',      `select=eq(n\\,0)`,
      '-vframes', '1',
      '-q:v',     '2',       // kualitas tinggi
      '-y',       framePath,
    ];

    const proc = spawn('ffmpeg', args);
    let stderr  = '';
    proc.stderr.on('data', d => { stderr += d.toString(); });

    proc.on('close', (code) => {
      if (code !== 0) {
        logger.error({ stderr: stderr.slice(-400) }, 'ffmpeg extract frame gagal');
        resolve(false);
      } else {
        resolve(true);
      }
    });

    proc.on('error', (err) => {
      if (err.code === 'ENOENT') {
        logger.error('ffmpeg tidak ditemukan');
      }
      resolve(false);
    });
  });
}

// ─── Static (gambar / frame video) ───────────────────────────────────────────

async function convertStaticToWebP(inputPath, outputPath, fit = 'contain') {
  const sharpFit = fit === 'cover' ? 'cover' : 'contain';

  for (let quality = 90; quality >= 40; quality -= 10) {
    await sharp(inputPath, { animated: false, failOn: 'none' })
      .resize(TARGET_PX, TARGET_PX, {
        fit:              sharpFit,
        background:       { r: 0, g: 0, b: 0, alpha: 0 },
        withoutEnlargement: false,
      })
      .webp({ quality, effort: 4 })
      .toFile(outputPath);

    const { size } = await fs.stat(outputPath);
    logger.debug({ quality, sizeKb: Math.round(size / 1024) }, 'WebP statis');

    if (size <= MAX_STATIC_BYTES) return { success: true };
  }

  const { size } = await fs.stat(outputPath);
  if (size > MAX_STATIC_BYTES) {
    return {
      success: false,
      error: 'Gambar terlalu kompleks untuk dikompresi dalam batas ukuran stiker.',
    };
  }

  return { success: true };
}

// ─── Animated (GIF) ──────────────────────────────────────────────────────────

async function convertAnimatedToWebP(inputPath, outputPath) {
  // Coba sharp dulu (cepat untuk GIF)
  try {
    await sharp(inputPath, { animated: true, limitInputPixels: false })
      .resize(TARGET_PX, TARGET_PX, {
        fit:        'contain',
        background: { r: 0, g: 0, b: 0, alpha: 0 },
      })
      .webp({ quality: 70, effort: 4, loop: 0 })
      .toFile(outputPath);

    const { size } = await fs.stat(outputPath);
    if (size <= MAX_ANIMATED_BYTES) {
      logger.debug({ sizeKb: Math.round(size / 1024) }, 'Animated WebP via sharp OK');
      return { success: true };
    }

    // Coba kualitas lebih rendah
    await sharp(inputPath, { animated: true, limitInputPixels: false })
      .resize(TARGET_PX, TARGET_PX, { fit: 'contain', background: { r: 0, g: 0, b: 0, alpha: 0 } })
      .webp({ quality: 50, effort: 4, loop: 0 })
      .toFile(outputPath);

    const { size: size2 } = await fs.stat(outputPath);
    if (size2 <= MAX_ANIMATED_BYTES) return { success: true };

  } catch (sharpErr) {
    logger.debug({ err: sharpErr.message }, 'sharp animated gagal, coba ffmpeg');
  }

  // Fallback ke ffmpeg
  return convertAnimatedWithFfmpeg(inputPath, outputPath);
}

function convertAnimatedWithFfmpeg(inputPath, outputPath) {
  return new Promise((resolve) => {
    const vf = [
      `scale=${TARGET_PX}:${TARGET_PX}:force_original_aspect_ratio=decrease`,
      `pad=${TARGET_PX}:${TARGET_PX}:(ow-iw)/2:(oh-ih)/2:color=0x00000000`,
    ].join(',');

    const args = [
      '-i', inputPath,
      '-vf', vf,
      '-vcodec', 'libwebp_anim',
      '-loop', '0',
      '-preset', 'icon',
      '-an',
      '-vsync', '0',
      '-r', '12',
      '-compression_level', '6',
      '-quality', '60',
      '-y', outputPath,
    ];

    const proc = spawn('ffmpeg', args);
    let stderr  = '';
    proc.stderr.on('data', d => { stderr += d.toString(); });

    proc.on('close', async (code) => {
      if (code !== 0) {
        logger.warn({ stderr: stderr.slice(-300) }, 'ffmpeg animated WebP gagal, fallback static');
        // Fallback: ambil frame pertama dari GIF → static WebP
        const framePath = inputPath + '_frame.jpg';
        const ok = await extractFirstFrame(inputPath, framePath);
        if (ok) {
          const result = await convertStaticToWebP(framePath, outputPath, 'contain');
          await fs.unlink(framePath).catch(() => {});
          resolve(result);
        } else {
          resolve({ success: false, error: 'Gagal mengonversi GIF ke format stiker.' });
        }
        return;
      }

      try {
        const { size } = await fs.stat(outputPath);
        logger.debug({ sizeKb: Math.round(size / 1024) }, 'ffmpeg animated WebP OK');

        if (size > MAX_ANIMATED_BYTES) {
          resolve({
            success: false,
            error: 'GIF terlalu besar setelah kompresi. Coba GIF yang lebih pendek atau sederhana.',
          });
          return;
        }
        resolve({ success: true });
      } catch {
        resolve({ success: false, error: 'Gagal membaca file WebP hasil konversi.' });
      }
    });

    proc.on('error', () => {
      resolve({ success: false, error: 'ffmpeg tidak ditemukan. Pastikan ffmpeg sudah terinstal.' });
    });
  });
}
