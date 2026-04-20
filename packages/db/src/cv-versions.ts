import type Database from 'better-sqlite3';
import { uuid } from '@job-bot/shared';
import type { CvVersion } from '@job-bot/shared';

export function createCvVersionRepository(db: Database.Database) {
  const insert = db.prepare<[string, string, string, string | null, number | null]>(`
    INSERT INTO cv_versions (id, job_id, cv_json, pdf_path, match_score)
    VALUES (?, ?, ?, ?, ?)
  `);

  const findByJobId = db.prepare<[string], CvVersion>(
    'SELECT * FROM cv_versions WHERE job_id = ? ORDER BY created_at DESC',
  );

  const findById = db.prepare<[string], CvVersion>('SELECT * FROM cv_versions WHERE id = ?');

  const updatePdfPath = db.prepare<[string, string]>('UPDATE cv_versions SET pdf_path = ? WHERE id = ?');

  return {
    create(jobId: string, cvJson: string, matchScore?: number): string {
      const id = uuid();
      insert.run(id, jobId, cvJson, null, matchScore ?? null);
      return id;
    },

    findByJobId(jobId: string): CvVersion[] {
      return findByJobId.all(jobId);
    },

    findById(id: string): CvVersion | undefined {
      return findById.get(id) ?? undefined;
    },

    updatePdfPath(id: string, pdfPath: string): void {
      updatePdfPath.run(pdfPath, id);
    },

    latestForJob(jobId: string): CvVersion | undefined {
      return findByJobId.get(jobId) ?? undefined;
    },
  };
}

export type CvVersionRepository = ReturnType<typeof createCvVersionRepository>;
