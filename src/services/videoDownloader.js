// src/services/videoDownloader.js
// Pengunduh video TikTok (tanpa watermark) dan YouTube (.mp4 kompatibel WhatsApp)

import { execFile } from 'node:child_process';
import { createWriteStream, existsSync, promises as fs } from 'node:fs';
import path from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { promisify } from 'node:util';
import crypto from 'node:crypto';
import { config } from '../utils/config.js';
import { logger } from '../utils/logger.js';
import { createTempPath } from '../utils/tempFiles.js';

const execFileAsync = promisify(execFile);

const TIKTOK_HOSTS = ['tiktok.com', 'vt.tiktok.com', 'vm.tiktok.com'];
const YOUTUBE_HOSTS = ['youtube.com', 'youtu.be'];

function hostMatches(hostname, allowedDomains) {
  const h = hostname.toLowerCase();
  return allowedDomains.some(d => h === d || h.endsWith(`.${d}`));
}

/**
 * Ekstrak URL TikTok atau YouTube yang valid dari teks.
 * @param {string} text
 * @returns {{ url: string, platform: 'tiktok' | 'youtube' } | null}
 */
export function parseSupportedVideoUrl(text) {
  if (!text || typeof text !== 'string') return null;
  const match = text.match(/https?:\/\/[^\s<>"{}|\\^`[\]]+/i);
  if (!match) return null;

  let parsed;
  try {
    parsed = new URL(match[0]);
  } catch {
    return null;
  }

  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    return null;
  }

  if (hostMatches(parsed.hostname, TIKTOK_HOSTS)) {
    return { url: parsed.toString(), platform: 'tiktok' };
  }
  if (hostMatches(parsed.hostname, YOUTUBE_HOSTS)) {
    return { url: parsed.toString(), platform: 'youtube' };
  }
  return null;
}

/** Unduh URL media ke file lokal dengan batas ukuran maksimal */
async function downloadStreamToFile(mediaUrl, outPath, maxBytes) {
  const resp = await fetch(mediaUrl, {
    headers: {
      'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
    },
    signal: AbortSignal.timeout(60_000),
  });

  if (!resp.ok || !resp.body) {
    throw new Error(`HTTP ${resp.status} saat mengunduh media`);
  }

  const contentLen = Number(resp.headers.get('content-length') || 0);
  if (contentLen > 0 && contentLen > maxBytes) {
    throw new Error(`FILE_TOO_LARGE:${Math.ceil(contentLen / (1024 * 1024))}`);
  }

  let received = 0;
  const bodyStream = Readable.fromWeb(resp.body);
  bodyStream.on('data', (chunk) => {
    received += chunk.length;
    if (received > maxBytes) {
      bodyStream.destroy(new Error(`FILE_TOO_LARGE:${config.maxDownloadMb}`));
    }
  });

  await pipeline(bodyStream, createWriteStream(outPath));
  return outPath;
}

/** Unduh video atau slide foto TikTok tanpa watermark via API TikWM */
async function downloadTikTokViaApi(url, maxBytes) {
  const apiUrl = `https://www.tikwm.com/api/?url=${encodeURIComponent(url)}&hd=1`;
  const resp = await fetch(apiUrl, {
    headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)' },
    signal: AbortSignal.timeout(20_000),
  });

  if (!resp.ok) {
    throw new Error(`TikWM HTTP ${resp.status}`);
  }

  const json = await resp.json();
  if (json?.code !== 0 || !json?.data) {
    throw new Error(json?.msg || 'TikWM gagal mengambil data video');
  }

  const data = json.data;
  const title = (data.title || '').trim();
  const author = data.author?.unique_id ? `@${data.author.unique_id}` : (data.author?.nickname || '');

  // Jika postingan berupa slide foto TikTok
  if (Array.isArray(data.images) && data.images.length > 0) {
    const imagePaths = [];
    for (const imgUrl of data.images.slice(0, 10)) {
      const imgPath = createTempPath('jpg');
      await downloadStreamToFile(imgUrl, imgPath, maxBytes);
      imagePaths.push(imgPath);
    }
    return {
      type: 'images',
      paths: imagePaths,
      title,
      author,
    };
  }

  // Pilih HD tanpa watermark jika muat di batas ukuran, jika tidak pakai SD tanpa watermark
  const candidates = [];
  if (data.hdplay && (!data.hd_size || data.hd_size <= maxBytes)) {
    candidates.push(data.hdplay);
  }
  if (data.play) {
    candidates.push(data.play);
  }

  if (candidates.length === 0) {
    throw new Error('Link video TikTok tidak ditemukan');
  }

  let lastErr;
  for (const videoUrl of candidates) {
    const outPath = createTempPath('mp4');
    try {
      await downloadStreamToFile(videoUrl, outPath, maxBytes);
      return {
        type: 'video',
        path: outPath,
        title,
        author,
      };
    } catch (err) {
      lastErr = err;
      await fs.unlink(outPath).catch(() => {});
      // Jika HD terlalu besar dan masih ada kandidat SD, coba SD
      if (err.message?.startsWith('FILE_TOO_LARGE:') && candidates.length > 1) {
        continue;
      }
      throw err;
    }
  }

  throw lastErr || new Error('Gagal mengunduh video TikTok');
}

/** Unduh video memakai yt-dlp (dipakai untuk YouTube & fallback TikTok) */
async function downloadWithYtDlp(url, platform) {
  const maxMb = config.maxDownloadMb;
  const baseName = `dl_${crypto.randomUUID()}`;
  const outTemplate = path.join(config.tmpDir, `${baseName}.%(ext)s`);

  const args = [
    '--no-playlist',
    '--no-warnings',
    '--js-runtimes', 'node',
    '--max-filesize', `${maxMb}M`,
    '-f', `bv*[vcodec^=avc1][height<=720][filesize<${maxMb}M]+ba[acodec^=mp4a]/b[ext=mp4][height<=720][filesize<${maxMb}M]/bv*[height<=720]+ba/b[height<=720]/best`,
    '-S', 'vcodec:h264,res:720,acodec:m4a',
    '--merge-output-format', 'mp4',
    '-o', outTemplate,
    '--print', 'after_move:filepath',
    '--print', 'title',
    url,
  ];

  logger.debug({ platform, url }, 'Menjalankan yt-dlp');

  let stdout;
  try {
    const res = await execFileAsync('yt-dlp', args, { timeout: 90_000, maxBuffer: 4 * 1024 * 1024 });
    stdout = res.stdout;
  } catch (err) {
    const stderr = String(err.stderr || err.message || '');
    if (stderr.includes('File is larger than max-filesize') || stderr.includes('max-filesize')) {
      throw new Error(`FILE_TOO_LARGE:${maxMb}`);
    }
    throw new Error(stderr.split('\n').filter(Boolean).slice(-2).join(' ') || 'yt-dlp gagal mengunduh video');
  }

  const lines = stdout.trim().split(/\r?\n/).map(s => s.trim()).filter(Boolean);
  const filePath = lines.find(l => existsSync(l)) || path.join(config.tmpDir, `${baseName}.mp4`);
  const title = lines.length >= 2 && filePath === lines[lines.length - 1]
    ? lines[0]
    : (lines.length >= 2 ? lines[lines.length - 1] : '');

  if (!existsSync(filePath)) {
    throw new Error(`FILE_TOO_LARGE:${maxMb}`);
  }

  const stat = await fs.stat(filePath);
  if (stat.size > maxMb * 1024 * 1024) {
    await fs.unlink(filePath).catch(() => {});
    throw new Error(`FILE_TOO_LARGE:${maxMb}`);
  }

  return {
    type: 'video',
    path: filePath,
    title: title === filePath ? '' : title,
    author: '',
  };
}

/**
 * Unduh video dari URL TikTok (tanpa watermark) atau YouTube.
 *
 * @param {string} rawUrl
 * @param {'tiktok' | 'youtube'} platform
 * @returns {Promise<{ type: 'video', path: string, title: string, author: string } | { type: 'images', paths: string[], title: string, author: string }>}
 */
export async function downloadVideoFromUrl(rawUrl, platform) {
  const maxBytes = config.maxDownloadMb * 1024 * 1024;

  if (platform === 'tiktok') {
    try {
      return await downloadTikTokViaApi(rawUrl, maxBytes);
    } catch (apiErr) {
      if (apiErr.message?.startsWith('FILE_TOO_LARGE:')) {
        throw apiErr;
      }
      logger.warn({ err: apiErr.message }, 'TikWM gagal, fallback ke yt-dlp');
      return await downloadWithYtDlp(rawUrl, 'tiktok');
    }
  }

  if (platform === 'youtube') {
    return await downloadWithYtDlp(rawUrl, 'youtube');
  }

  throw new Error('Platform tidak didukung');
}
