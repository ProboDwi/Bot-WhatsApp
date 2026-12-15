// src/store/database.js
// Penyimpanan ringan berbasis SQLite: daftar blokir dan statistik job

import Database from 'better-sqlite3';
import path from 'path';
import fs from 'fs';
import { config } from '../utils/config.js';
import { logger } from '../utils/logger.js';

let db;

/** Inisialisasi database dan buat tabel jika belum ada */
export function initDatabase() {
  fs.mkdirSync(config.dataDir, { recursive: true });
  const dbPath = path.join(config.dataDir, 'bot.db');

  db = new Database(dbPath, {
    // Aktifkan WAL mode untuk performa lebih baik
    // fileMustExist: false,
  });

  db.pragma('journal_mode = WAL');
  db.pragma('foreign_keys = ON');

  db.exec(`
    CREATE TABLE IF NOT EXISTS blocked_users (
      jid        TEXT PRIMARY KEY,
      blocked_at INTEGER NOT NULL DEFAULT (unixepoch()),
      blocked_by TEXT
    );

    CREATE TABLE IF NOT EXISTS job_stats (
      id           INTEGER PRIMARY KEY CHECK (id = 1),
      total_jobs   INTEGER NOT NULL DEFAULT 0,
      failed_jobs  INTEGER NOT NULL DEFAULT 0,
      updated_at   INTEGER NOT NULL DEFAULT (unixepoch())
    );

    CREATE TABLE IF NOT EXISTS settings (
      key   TEXT PRIMARY KEY,
      value TEXT
    );

    CREATE TABLE IF NOT EXISTS sticker_cache (
      msg_id     TEXT PRIMARY KEY,
      key_json   TEXT NOT NULL,
      msg_bytes  BLOB NOT NULL,
      created_at INTEGER NOT NULL DEFAULT (unixepoch())
    );

    INSERT OR IGNORE INTO job_stats (id, total_jobs, failed_jobs)
    VALUES (1, 0, 0);
  `);

  logger.info({ path: dbPath }, 'Database SQLite siap');
  return db;
}

// ─── Daftar Blokir ───────────────────────────────────────────────────────────

/** Cek apakah JID diblokir */
export function isBlocked(jid) {
  ensureDb();
  const row = db.prepare('SELECT 1 FROM blocked_users WHERE jid = ?').get(jid);
  return !!row;
}

/** Blokir pengguna */
export function blockUser(jid, blockedBy = null) {
  ensureDb();
  db.prepare(`
    INSERT OR REPLACE INTO blocked_users (jid, blocked_at, blocked_by)
    VALUES (?, unixepoch(), ?)
  `).run(jid, blockedBy);
}

/** Buka blokir pengguna, kembalikan true jika berhasil */
export function unblockUser(jid) {
  ensureDb();
  const result = db.prepare('DELETE FROM blocked_users WHERE jid = ?').run(jid);
  return result.changes > 0;
}

/** Ambil semua pengguna yang diblokir */
export function getBlockedUsers() {
  ensureDb();
  return db.prepare('SELECT jid, blocked_at, blocked_by FROM blocked_users ORDER BY blocked_at DESC').all();
}

// ─── Statistik Job ───────────────────────────────────────────────────────────

/** Tambah hitungan total job */
export function incrementJobCount() {
  ensureDb();
  db.prepare(`
    UPDATE job_stats SET total_jobs = total_jobs + 1, updated_at = unixepoch() WHERE id = 1
  `).run();
}

/** Tambah hitungan job gagal */
export function incrementFailCount() {
  ensureDb();
  db.prepare(`
    UPDATE job_stats SET failed_jobs = failed_jobs + 1, updated_at = unixepoch() WHERE id = 1
  `).run();
}

/** Ambil statistik */
export function getStats() {
  ensureDb();
  return db.prepare('SELECT total_jobs, failed_jobs, updated_at FROM job_stats WHERE id = 1').get();
}

// ─── Pengaturan Key-Value ────────────────────────────────────────────────────

/** Ambil nilai pengaturan */
export function getSetting(key) {
  ensureDb();
  const row = db.prepare('SELECT value FROM settings WHERE key = ?').get(key);
  return row ? row.value : null;
}

/** Simpan nilai pengaturan */
export function setSetting(key, value) {
  ensureDb();
  if (value === null || value === undefined) {
    db.prepare('DELETE FROM settings WHERE key = ?').run(key);
    return;
  }
  db.prepare(`
    INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)
  `).run(key, String(value));
}

// ─── Cache Sound Sticker (agar reply .kirims tetap punya audio) ─────────────

/** Simpan metadata stiker bersuara berdasarkan message ID */
export function saveCachedSticker(msgId, keyObj, msgBytes) {
  if (!msgId || !msgBytes?.length) return;
  ensureDb();
  db.prepare(`
    INSERT OR REPLACE INTO sticker_cache (msg_id, key_json, msg_bytes, created_at)
    VALUES (?, ?, ?, unixepoch())
  `).run(msgId, JSON.stringify(keyObj || {}), Buffer.from(msgBytes));

  // Simpan maksimal 200 stiker terbaru
  db.prepare(`
    DELETE FROM sticker_cache
    WHERE msg_id NOT IN (
      SELECT msg_id FROM sticker_cache ORDER BY created_at DESC LIMIT 200
    )
  `).run();
}

/** Ambil metadata stiker bersuara dari cache berdasarkan message ID */
export function getCachedSticker(msgId) {
  if (!msgId) return null;
  ensureDb();
  const row = db.prepare('SELECT key_json, msg_bytes FROM sticker_cache WHERE msg_id = ?').get(msgId);
  if (!row) return null;
  try {
    return {
      key: JSON.parse(row.key_json),
      msgBytes: row.msg_bytes,
    };
  } catch {
    return null;
  }
}

// ─── Helper ──────────────────────────────────────────────────────────────────

function ensureDb() {
  if (!db) throw new Error('Database belum diinisialisasi. Panggil initDatabase() terlebih dahulu.');
}
