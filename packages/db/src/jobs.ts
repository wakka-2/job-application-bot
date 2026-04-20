import type Database from 'better-sqlite3';
import { uuid, toISO } from '@job-bot/shared';
import type { Job, ScrapedJob, JobStatus } from '@job-bot/shared';

export function createJobRepository(db: Database.Database) {
  const insert = db.prepare<[string, string, string, string, string, string, number, string, string, string, string | null]>(`
    INSERT OR IGNORE INTO jobs
      (id, platform, platform_id, title, company, location, remote,
       description, url, apply_method, posted_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  const findById = db.prepare<[string], Job>('SELECT * FROM jobs WHERE id = ?');

  const findByStatus = db.prepare<[string], Job>('SELECT * FROM jobs WHERE status = ? ORDER BY scraped_at DESC');

  const updateStatus = db.prepare<[string, string]>('UPDATE jobs SET status = ? WHERE id = ?');

  const markStale = db.prepare<[string]>(`
    UPDATE jobs
    SET status = 'stale'
    WHERE status = 'new'
      AND posted_at IS NOT NULL
      AND posted_at < datetime('now', ? || ' days')
  `);

  const countByStatus = db.prepare<[], { status: string; count: number }>(`
    SELECT status, COUNT(*) as count FROM jobs GROUP BY status
  `);

  return {
    upsert(scraped: ScrapedJob): string {
      const id = uuid();
      insert.run(
        id,
        scraped.platform,
        scraped.platform_id,
        scraped.title,
        scraped.company,
        scraped.location,
        scraped.remote,
        scraped.description,
        scraped.url,
        scraped.apply_method,
        scraped.posted_at,
      );
      // Return the id of the existing row if insert was ignored
      const existing = db
        .prepare<[string, string], Job>('SELECT id FROM jobs WHERE platform = ? AND url = ?')
        .get(scraped.platform, scraped.url);
      return existing?.id ?? id;
    },

    findById(id: string): Job | undefined {
      return findById.get(id) ?? undefined;
    },

    findByStatus(status: JobStatus): Job[] {
      return findByStatus.all(status);
    },

    updateStatus(id: string, status: JobStatus): void {
      updateStatus.run(status, id);
    },

    markStaleOlderThan(days: number): number {
      const result = markStale.run(`-${days}`);
      return result.changes;
    },

    countByStatus(): Record<string, number> {
      const rows = countByStatus.all();
      return Object.fromEntries(rows.map((r) => [r.status, r.count]));
    },

    // Bulk insert for scraper runs — wrapped in transaction for performance
    bulkUpsert(jobs: ScrapedJob[]): number {
      let inserted = 0;
      const checkExists = db.prepare<[string, string], { id: string }>(
        'SELECT id FROM jobs WHERE platform = ? AND url = ?',
      );
      // Capture insert statement in closure — avoids `this` context loss inside transaction
      const txn = db.transaction((batch: ScrapedJob[]) => {
        for (const job of batch) {
          const exists = checkExists.get(job.platform, job.url);
          if (!exists) {
            const id = uuid();
            insert.run(
              id,
              job.platform,
              job.platform_id,
              job.title,
              job.company,
              job.location,
              job.remote,
              job.description,
              job.url,
              job.apply_method,
              job.posted_at,
            );
            inserted++;
          }
        }
      });
      txn(jobs);
      return inserted;
    },
  };
}

export type JobRepository = ReturnType<typeof createJobRepository>;
