// src/services/textOverlay.js
// Overlay teks ke video, GIF, dan gambar menggunakan ffmpeg drawtext filter
// Posisi: bawah-tengah (seperti subtitle)
// Gaya: teks putih + background hitam transparan

import { execFile } from 'node:child_process';
import { existsSync, promises as fs } from 'node:fs';
import path from 'node:path';
import { promisify } from 'node:util';
import sharp from 'sharp';
import { logger } from '../utils/logger.js';
import { createTempPath, cleanupFiles } from '../utils/tempFiles.js';

const execFileAsync = promisify(execFile);

const VIDEO_EXTS = new Set(['mp4', 'mov', 'webm', 'mkv', 'avi', '3gp', 'm4v']);

const FONT_CANDIDATES = [
  // Windows
  'C:/Windows/Fonts/arialbd.ttf',
  'C:/Windows/Fonts/seguisb.ttf',
  'C:/Windows/Fonts/arial.ttf',
  'C:/Windows/Fonts/segoeui.ttf',
  'C:/Windows/Fonts/calibrib.ttf',
  // Linux / Docker (Debian / Ubuntu / Alpine)
  '/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf',
  '/usr/share/fonts/dejavu/DejaVuSans-Bold.ttf',
  '/usr/share/fonts/truetype/liberation/LiberationSans-Bold.ttf',
  '/usr/share/fonts/truetype/noto/NotoSans-Bold.ttf',
];

/** Cari font yang tersedia di sistem */
function findFontFile() {
  for (const candidate of FONT_CANDIDATES) {
    if (existsSync(candidate)) {
      return candidate;
    }
  }
  return null;
}

/** Escape path file untuk nilai opsi filter ffmpeg (Windows drive C: -> C\:) */
function escapeFilterPath(filePath) {
  return filePath
    .replace(/\\/g, '/')
    .replace(/:/g, '\\:')
    .replace(/'/g, "\\'");
}

/** Bungkus teks panjang menjadi beberapa baris agar tidak terpotong di tepi stiker */
function wrapText(text, maxCharsPerLine = 22) {
  const paragraphs = text.replace(/\r\n?/g, '\n').split('\n');
  const lines = [];

  for (const para of paragraphs) {
    const words = para.trim().split(/\s+/).filter(Boolean);
    if (words.length === 0) continue;

    let current = '';
    for (const word of words) {
      if (!current) {
        current = word;
      } else if ((current.length + 1 + word.length) <= maxCharsPerLine) {
        current += ' ' + word;
      } else {
        lines.push(current);
        current = word;
      }
    }
    if (current) lines.push(current);
  }

  return lines.slice(0, 5).join('\n');
}

/** Bangun string filter drawtext ffmpeg */
function buildDrawtextFilter({ fontFile, textFilePath, maxLineLen, includeTextAlign = true }) {
  const divisor = maxLineLen <= 12 ? 10 : maxLineLen <= 18 ? 12 : 14;
  const parts = [];

  if (fontFile) {
    parts.push(`fontfile='${escapeFilterPath(fontFile)}'`);
  }

  parts.push(
    `textfile='${escapeFilterPath(textFilePath)}'`,
    'expansion=none',
    `fontsize=max(18\\,min(w\\,h)/${divisor})`,
    'fontcolor=white',
    'box=1',
    'boxcolor=black@0.55',
    'boxborderw=12',
    'x=(w-text_w)/2',
    'y=h-text_h-max(16\\,h*0.05)',
    'line_spacing=4',
  );

  if (includeTextAlign) {
    parts.push('text_align=C');
  }

  return `drawtext=${parts.join(':')}`;
}

/**
 * Tambahkan overlay teks ke video, GIF, atau gambar menggunakan ffmpeg drawtext.
 * Teks diletakkan di bagian bawah-tengah seperti subtitle.
 *
 * @param {string} inputPath  - Path media input
 * @param {string} text       - Teks yang akan ditampilkan
 * @param {string} inputExt   - Ekstensi input (misal 'mp4', 'jpg', 'png', 'gif', 'webp')
 * @returns {Promise<{ outputPath: string }>}
 */
export async function addTextOverlay(inputPath, text, inputExt = 'mp4') {
  const cleanText = String(text || '').trim().slice(0, 200);
  if (!cleanText) {
    return { outputPath: inputPath };
  }

  const wrappedText = wrapText(cleanText, 22) || cleanText;
  const maxLineLen = Math.max(...wrappedText.split('\n').map(l => l.length));
  const ext = String(inputExt || path.extname(inputPath).replace(/^\./, '') || 'mp4').toLowerCase();

  const fontFile = findFontFile();
  const textFilePath = createTempPath('txt');
  const tempCleanup = [textFilePath];

  await fs.writeFile(textFilePath, wrappedText, 'utf8');

  let actualInput = inputPath;
  let targetExt = ext;

  try {
    // WebP statis dikonversi dulu ke PNG via sharp agar decoder ffmpeg tidak bermasalah
    if (ext === 'webp') {
      const pngInput = createTempPath('png');
      tempCleanup.push(pngInput);
      await sharp(inputPath).png().toFile(pngInput);
      actualInput = pngInput;
      targetExt = 'png';
    } else if (VIDEO_EXTS.has(ext)) {
      // Output video selalu memakai container .mp4 agar libx264 kompatibel
      targetExt = 'mp4';
    } else if (ext === 'jpeg') {
      targetExt = 'jpg';
    }

    const outputPath = createTempPath(targetExt);

    const runFfmpegWithFilter = async (includeTextAlign) => {
      const drawtext = buildDrawtextFilter({
        fontFile,
        textFilePath,
        maxLineLen,
        includeTextAlign,
      });

      let args;
      if (VIDEO_EXTS.has(ext)) {
        // Pastikan dimensi genap untuk yuv420p libx264
        const vf = `scale=trunc(iw/2)*2:trunc(ih/2)*2,${drawtext}`;
        const audioCodecArgs = (ext === 'mp4' || ext === 'mov')
          ? ['-c:a', 'copy']
          : ['-c:a', 'aac', '-b:a', '128k'];

        args = [
          '-y', '-hide_banner', '-loglevel', 'error',
          '-i', actualInput,
          '-vf', vf,
          '-c:v', 'libx264',
          '-pix_fmt', 'yuv420p',
          ...audioCodecArgs,
          '-preset', 'fast',
          '-crf', '23',
          '-movflags', '+faststart',
          outputPath,
        ];
      } else if (targetExt === 'gif') {
        const vf = `${drawtext},split[s0][s1];[s0]palettegen=reserve_transparent=on:transparency_color=ffffff[p];[s1][p]paletteuse`;
        args = [
          '-y', '-hide_banner', '-loglevel', 'error',
          '-i', actualInput,
          '-vf', vf,
          outputPath,
        ];
      } else {
        // Gambar statis (jpg / png)
        const qualityArgs = targetExt === 'jpg' ? ['-q:v', '2'] : [];
        args = [
          '-y', '-hide_banner', '-loglevel', 'error',
          '-i', actualInput,
          '-vf', drawtext,
          '-frames:v', '1',
          ...qualityArgs,
          outputPath,
        ];
      }

      await execFileAsync('ffmpeg', args, { timeout: 60_000 });
    };

    logger.debug({ inputPath, outputPath, ext, targetExt, fontFile, text: wrappedText }, 'Menambahkan teks overlay');

    try {
      await runFfmpegWithFilter(true);
    } catch (err) {
      // Fallback jika versi ffmpeg tidak mendukung text_align=C
      logger.warn({ err: err.stderr || err.message }, 'drawtext gagal, mencoba fallback tanpa text_align');
      await runFfmpegWithFilter(false);
    }

    logger.debug({ outputPath }, 'Text overlay berhasil diterapkan');
    return { outputPath };
  } finally {
    await cleanupFiles(...tempCleanup);
  }
}
