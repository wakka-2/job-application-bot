import { join } from 'path';
import { createLogger } from '@job-bot/shared';
import { tailorCV, scoreMatch, renderCVtoPdf, TailorError } from '@job-bot/cv-engine';
import type { CV } from '@job-bot/cv-engine';
import type { Repositories } from '@job-bot/db';
import type { TelegramService } from './telegram.js';

const logger = createLogger('tailor');

/**
 * After scraping, runs each new job through:
 *   1. CV tailoring (Claude API)
 *   2. Match scoring (TF-IDF)
 *   3. PDF rendering
 *   4. Telegram notification for human review
 */
export async function processPendingJobs(
  repos: Repositories,
  telegram: TelegramService,
  masterCv: CV,
  apiKey: string,
  pdfOutputDir: string,
): Promise<void> {
  const newJobs = repos.jobs.findByStatus('new');
  logger.info('Processing new jobs', { count: newJobs.length });

  for (const job of newJobs) {
    try {
      // Skip if CV version already exists (e.g., retry after crash)
      const existing = repos.cvVersions.latestForJob(job.id);
      if (existing) {
        repos.jobs.updateStatus(job.id, 'queued');
        continue;
      }

      const tailored = await tailorCV(job.description || job.title, masterCv, apiKey);
      const score = scoreMatch(job.description || job.title, tailored);

      const cvVersionId = repos.cvVersions.create(job.id, JSON.stringify(tailored), score);

      // Render PDF
      const pdfPath = join(pdfOutputDir, `${cvVersionId}.pdf`);
      await renderCVtoPdf(tailored, pdfPath);
      repos.cvVersions.updatePdfPath(cvVersionId, pdfPath);

      repos.jobs.updateStatus(job.id, 'queued');

      // Only notify for jobs above minimum match threshold
      if (score >= 0.3) {
        await telegram.notifyJobReady(job, score, cvVersionId);
      } else {
        logger.info('Job below match threshold, auto-rejecting', { jobId: job.id, score });
        repos.jobs.updateStatus(job.id, 'rejected');
      }
    } catch (err) {
      if (err instanceof TailorError) {
        logger.error('CV tailoring failed', { jobId: job.id, error: err.message });
        await telegram.notifyError('tailor', `Failed for "${job.title}" @ ${job.company}: ${err.message}`);
      } else {
        logger.error('Unexpected pipeline error', {
          jobId: job.id,
          error: err instanceof Error ? err.message : String(err),
        });
      }
    }
  }
}
