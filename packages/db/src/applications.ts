import type Database from 'better-sqlite3';
import type { Application, ApplicationMethod, ApplicationResponse } from '@job-bot/shared';

export function createApplicationRepository(db: Database.Database) {
  const insert = db.prepare<[string, string, string]>(`
    INSERT INTO applications (job_id, cv_version_id, method)
    VALUES (?, ?, ?)
  `);

  const findByJobId = db.prepare<[string], Application>(
    'SELECT * FROM applications WHERE job_id = ? ORDER BY applied_at DESC',
  );

  const updateResponse = db.prepare<[string, string, string]>(`
    UPDATE applications
    SET response = ?, response_at = datetime('now')
    WHERE id = ?
  `);

  const countThisWeek = db.prepare<[], { count: number }>(`
    SELECT COUNT(*) as count FROM applications
    WHERE applied_at >= datetime('now', '-7 days')
  `);

  const countToday = db.prepare<[], { count: number }>(`
    SELECT COUNT(*) as count FROM applications
    WHERE applied_at >= datetime('now', 'start of day')
  `);

  return {
    create(jobId: string, cvVersionId: string, method: ApplicationMethod): number {
      const result = insert.run(jobId, cvVersionId, method);
      return Number(result.lastInsertRowid);
    },

    findByJobId(jobId: string): Application[] {
      return findByJobId.all(jobId);
    },

    recordResponse(id: number, response: ApplicationResponse): void {
      updateResponse.run(response, String(id));
    },

    countThisWeek(): number {
      return countThisWeek.get()?.count ?? 0;
    },

    countToday(): number {
      return countToday.get()?.count ?? 0;
    },
  };
}

export type ApplicationRepository = ReturnType<typeof createApplicationRepository>;
