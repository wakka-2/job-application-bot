-- Migration: 001_initial
-- WAL mode for concurrent reads alongside single writer
PRAGMA journal_mode=WAL;
PRAGMA foreign_keys=ON;

-- ─── JOBS ──────────────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS jobs (
  id           TEXT    NOT NULL PRIMARY KEY,
  platform     TEXT    NOT NULL,
  platform_id  TEXT    NOT NULL,
  title        TEXT    NOT NULL,
  company      TEXT    NOT NULL,
  location     TEXT    NOT NULL,
  remote       INTEGER NOT NULL DEFAULT 0
                       CHECK(remote IN (0, 1, 2)),
  description  TEXT    NOT NULL,
  url          TEXT    NOT NULL,
  apply_method TEXT    NOT NULL
                       CHECK(apply_method IN ('easy_apply', 'email', 'external')),
  posted_at    TEXT,
  scraped_at   TEXT    NOT NULL DEFAULT (datetime('now')),
  status       TEXT    NOT NULL DEFAULT 'new'
                       CHECK(status IN ('new', 'queued', 'approved', 'applied', 'rejected', 'stale'))
);

CREATE UNIQUE INDEX IF NOT EXISTS ux_jobs_platform_url
  ON jobs(platform, url);

CREATE INDEX IF NOT EXISTS ix_jobs_status
  ON jobs(status);

CREATE INDEX IF NOT EXISTS ix_jobs_scraped_at
  ON jobs(scraped_at DESC);

-- ─── CV VERSIONS ───────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS cv_versions (
  id           TEXT    NOT NULL PRIMARY KEY,
  job_id       TEXT    NOT NULL REFERENCES jobs(id) ON DELETE CASCADE,
  cv_json      TEXT    NOT NULL,
  pdf_path     TEXT,
  match_score  REAL,
  created_at   TEXT    NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS ix_cv_versions_job_id
  ON cv_versions(job_id);

-- ─── APPLICATIONS ──────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS applications (
  id             INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
  job_id         TEXT    NOT NULL REFERENCES jobs(id) ON DELETE RESTRICT,
  cv_version_id  TEXT    NOT NULL REFERENCES cv_versions(id),
  applied_at     TEXT    NOT NULL DEFAULT (datetime('now')),
  method         TEXT    NOT NULL
                         CHECK(method IN ('easy_apply', 'email', 'manual')),
  response       TEXT             CHECK(response IN ('interview', 'rejection', 'ghosted')),
  response_at    TEXT,
  notes          TEXT
);

CREATE INDEX IF NOT EXISTS ix_applications_job_id
  ON applications(job_id);

-- ─── LOGS ──────────────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS logs (
  id           INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
  level        TEXT    NOT NULL CHECK(level IN ('info', 'warn', 'error')),
  module       TEXT    NOT NULL,
  message      TEXT    NOT NULL,
  context      TEXT,
  created_at   TEXT    NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS ix_logs_level_module
  ON logs(level, module, created_at DESC);

-- ─── SETTINGS ──────────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS settings (
  key        TEXT NOT NULL PRIMARY KEY,
  value      TEXT NOT NULL,
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

INSERT OR IGNORE INTO settings(key, value) VALUES
  ('daily_apply_limit', '10'),
  ('active_platforms', '["arbeitsagentur","indeed","stepstone"]'),
  ('linkedin_daily_limit', '8'),
  ('scrape_stale_days', '14');
