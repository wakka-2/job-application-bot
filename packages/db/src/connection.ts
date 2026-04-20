import Database from 'better-sqlite3';
import { mkdirSync, readFileSync } from 'fs';
import { dirname, join } from 'path';
import { fileURLToPath } from 'url';
import { createLogger } from '@job-bot/shared';

const logger = createLogger('db');
const __dirname = dirname(fileURLToPath(import.meta.url));

let _db: Database.Database | null = null;

export function getDb(dbPath: string): Database.Database {
  if (_db) return _db;

  mkdirSync(dirname(dbPath), { recursive: true });

  _db = new Database(dbPath, { verbose: process.env['NODE_ENV'] === 'development' ? undefined : undefined });

  // WAL mode for concurrent reads + single writer
  _db.pragma('journal_mode = WAL');
  _db.pragma('foreign_keys = ON');
  _db.pragma('synchronous = NORMAL'); // safe with WAL, faster than FULL

  runMigrations(_db);

  logger.info('Database connected', { path: dbPath });
  return _db;
}

function runMigrations(db: Database.Database): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS _migrations (
      name TEXT NOT NULL PRIMARY KEY,
      applied_at TEXT NOT NULL DEFAULT (datetime('now'))
    )
  `);

  const migrationsDir = join(__dirname, '..', 'migrations');
  const migration = readFileSync(join(migrationsDir, '001_initial.sql'), 'utf-8');
  const name = '001_initial';

  const already = db.prepare('SELECT name FROM _migrations WHERE name = ?').get(name);
  if (!already) {
    db.exec(migration);
    db.prepare('INSERT INTO _migrations(name) VALUES(?)').run(name);
    logger.info('Migration applied', { name });
  }
}

export function closeDb(): void {
  _db?.close();
  _db = null;
}
