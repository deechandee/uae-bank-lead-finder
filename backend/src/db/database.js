import Database from 'better-sqlite3';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const DEFAULT_DB_PATH = path.resolve(__dirname, '../../data/leads.db');

export const DEFAULT_SETTINGS = {
  cron_expression: '0 9 * * *',
  cron_time: '09:00',
  timezone: 'Asia/Dubai',
  automation_enabled: 'true',
  scraper_mode: 'apify', // 'apify' | 'playwright' | 'raw_paste'
  max_age_days: '30', // '30' (initial/full) or '2' (fast daily incremental)
  bio_enrichment_enabled: 'true',
  discovery_enabled: 'false',
  discovery_keywords:
    'UAE corporate bank account,Dubai business bank account,Wio bank rejected,IFZA bank account opening,non resident UAE bank account',
};

let dbInstance = null;

export function createDatabase(dbPath = process.env.DB_PATH || DEFAULT_DB_PATH) {
  if (dbPath !== ':memory:') {
    const dir = path.dirname(dbPath);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
  }

  const db = new Database(dbPath);
  db.pragma('journal_mode = WAL');
  db.pragma('foreign_keys = ON');

  initializeSchema(db);
  seedDefaultSettings(db);
  return db;
}

export function getDb() {
  if (!dbInstance) {
    dbInstance = createDatabase();
  }
  return dbInstance;
}

export function initializeSchema(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS leads (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      clean_name TEXT NOT NULL,
      raw_author_name TEXT,
      platform TEXT NOT NULL CHECK(platform IN ('instagram', 'facebook')),
      profile_url TEXT,
      normalized_profile_url TEXT UNIQUE,
      mobile_number TEXT UNIQUE,
      contact_status TEXT NOT NULL DEFAULT 'DM_REQUIRED' CHECK(contact_status IN ('HAS_MOBILE', 'DM_REQUIRED')),
      mobile_source TEXT,
      requirement TEXT NOT NULL,
      raw_comment TEXT,
      comment_age_label TEXT,
      comment_timestamp TEXT,
      post_url TEXT,
      intent_score INTEGER DEFAULT 50,
      status TEXT NOT NULL DEFAULT 'New' CHECK(status IN ('New', 'Contacted', 'Converted', 'Not Interested')),
      notes TEXT DEFAULT '',
      first_seen_at TEXT NOT NULL,
      last_seen_at TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_leads_contact_status ON leads(contact_status);
    CREATE INDEX IF NOT EXISTS idx_leads_status ON leads(status);
    CREATE INDEX IF NOT EXISTS idx_leads_created_at ON leads(created_at);
    CREATE INDEX IF NOT EXISTS idx_leads_last_seen_at ON leads(last_seen_at);

    CREATE TABLE IF NOT EXISTS seen_comments (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      comment_hash TEXT NOT NULL UNIQUE,
      platform TEXT NOT NULL,
      normalized_profile_url TEXT,
      post_url TEXT,
      comment_timestamp TEXT,
      classification TEXT NOT NULL,
      seen_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_seen_comments_hash ON seen_comments(comment_hash);

    CREATE TABLE IF NOT EXISTS watchlist_urls (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      url TEXT NOT NULL UNIQUE,
      platform TEXT NOT NULL CHECK(platform IN ('instagram', 'facebook')),
      label TEXT DEFAULT '',
      active INTEGER NOT NULL DEFAULT 1,
      last_scanned_at TEXT,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS daily_runs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      run_date TEXT NOT NULL,
      started_at TEXT NOT NULL,
      finished_at TEXT,
      trigger_type TEXT NOT NULL DEFAULT 'scheduled',
      scraper_mode TEXT NOT NULL DEFAULT 'apify',
      status TEXT NOT NULL DEFAULT 'running',
      posts_scanned INTEGER NOT NULL DEFAULT 0,
      new_comments_checked INTEGER NOT NULL DEFAULT 0,
      old_comments_skipped INTEGER NOT NULL DEFAULT 0,
      duplicates_blocked INTEGER NOT NULL DEFAULT 0,
      new_leads_added INTEGER NOT NULL DEFAULT 0,
      leads_updated INTEGER NOT NULL DEFAULT 0,
      leads_with_mobile INTEGER NOT NULL DEFAULT 0,
      error_message TEXT
    );

    CREATE INDEX IF NOT EXISTS idx_daily_runs_started_at ON daily_runs(started_at);

    CREATE TABLE IF NOT EXISTS settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
  `);
}

export function seedDefaultSettings(db) {
  const now = new Date().toISOString();
  const stmt = db.prepare(`
    INSERT OR IGNORE INTO settings (key, value, updated_at)
    VALUES (?, ?, ?)
  `);

  const tx = db.transaction(() => {
    for (const [key, value] of Object.entries(DEFAULT_SETTINGS)) {
      stmt.run(key, String(value), now);
    }
  });
  tx();
}

export function getAllSettings(db) {
  const rows = db.prepare('SELECT key, value FROM settings').all();
  const result = { ...DEFAULT_SETTINGS };
  for (const row of rows) {
    result[row.key] = row.value;
  }
  return result;
}

export function updateSettings(db, updates) {
  const now = new Date().toISOString();
  const stmt = db.prepare(`
    INSERT INTO settings (key, value, updated_at)
    VALUES (?, ?, ?)
    ON CONFLICT(key) DO UPDATE SET
      value = excluded.value,
      updated_at = excluded.updated_at
  `);

  const tx = db.transaction(() => {
    for (const [key, value] of Object.entries(updates)) {
      if (value !== undefined && value !== null) {
        stmt.run(key, String(value), now);
      }
    }
  });
  tx();
  return getAllSettings(db);
}
