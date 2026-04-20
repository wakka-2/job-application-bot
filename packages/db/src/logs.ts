import type Database from 'better-sqlite3';
import type { LogLevel, LogModule } from '@job-bot/shared';
import { addSink } from '@job-bot/shared';

export function createLogRepository(db: Database.Database) {
  const insert = db.prepare<[string, string, string, string | null]>(`
    INSERT INTO logs (level, module, message, context)
    VALUES (?, ?, ?, ?)
  `);

  const findRecent = db.prepare<[number], { level: string; module: string; message: string; created_at: string }>(`
    SELECT level, module, message, created_at
    FROM logs
    ORDER BY created_at DESC
    LIMIT ?
  `);

  const purgeOld = db.prepare<[number]>(`
    DELETE FROM logs WHERE created_at < datetime('now', ? || ' days')
  `);

  // Wire logger sinks so all log calls auto-persist to DB
  addSink((entry) => {
    insert.run(
      entry.level,
      entry.module,
      entry.message,
      entry.context ? JSON.stringify(entry.context) : null,
    );
  });

  return {
    log(level: LogLevel, module: LogModule, message: string, context?: Record<string, unknown>): void {
      insert.run(level, module, message, context ? JSON.stringify(context) : null);
    },

    findRecent(limit = 100) {
      return findRecent.all(limit);
    },

    purgeOlderThan(days: number): number {
      return purgeOld.run(`-${days}`).changes;
    },
  };
}
