import cron from 'node-cron';
import { createLogger } from '@job-bot/shared';
import { scrapeArbeitsagentur, fetchArbeitsagenturDescription } from './scrapers/arbeitsagentur.js';
import { scrapeIndeed } from './scrapers/indeed.js';
import { scrapeStepstone } from './scrapers/stepstone.js';
import { processPendingJobs } from './pipeline.js';
import type { Repositories } from '@job-bot/db';
import type { TelegramService } from './telegram.js';
import type { CV } from '@job-bot/cv-engine';

const logger = createLogger('cron');

export interface CronConfig {
  repos: Repositories;
  telegram: TelegramService;
  masterCv: CV;
  apiKey: string;
  pdfOutputDir: string;
  linkedInProfileDir: string;
  searchKeywords: string[];
  searchLocation: string;
}

export function startCronJobs(cfg: CronConfig): void {
  // ── Daily scrape: 06:00 every day ──────────────────────────────────────────
  cron.schedule('0 6 * * *', () => void runDailyScrape(cfg), {
    timezone: 'Europe/Berlin',
  });

  // ── Stale job cleanup: every Sunday at 02:00 ───────────────────────────────
  cron.schedule('0 2 * * 0', () => void runStaleCleanup(cfg.repos), {
    timezone: 'Europe/Berlin',
  });

  // ── Log cleanup: first day of each month at 03:00 ─────────────────────────
  cron.schedule('0 3 1 * *', () => void runLogCleanup(cfg.repos), {
    timezone: 'Europe/Berlin',
  });

  logger.info('Cron jobs scheduled', {
    scrape: '06:00 daily',
    staleCleanup: 'Sunday 02:00',
    logCleanup: '1st of month 03:00',
  });
}

async function runDailyScrape(cfg: CronConfig): Promise<void> {
  logger.info('Daily scrape starting');
  const { repos, telegram, masterCv, apiKey, pdfOutputDir, searchKeywords, searchLocation } = cfg;

  let totalNew = 0;

  // Arbeitsagentur — no risk, run first
  try {
    const jobs = await scrapeArbeitsagentur({ keywords: searchKeywords, location: searchLocation });
    // Enrich descriptions from detail API
    for (const job of jobs) {
      if (!job.description) {
        job.description = await fetchArbeitsagenturDescription(job.platform_id);
      }
    }
    const inserted = repos.jobs.bulkUpsert(jobs);
    totalNew += inserted;
    await telegram.notifyScrapeSummary(inserted, 'Arbeitsagentur');
  } catch (err) {
    logger.error('Arbeitsagentur scrape failed', { error: err instanceof Error ? err.message : String(err) });
    await telegram.notifyError('scraper', `Arbeitsagentur failed: ${err instanceof Error ? err.message : String(err)}`);
  }

  // Indeed.de
  try {
    const jobs = await scrapeIndeed({ keywords: searchKeywords, location: searchLocation });
    const inserted = repos.jobs.bulkUpsert(jobs);
    totalNew += inserted;
    await telegram.notifyScrapeSummary(inserted, 'Indeed.de');
  } catch (err) {
    logger.error('Indeed scrape failed', { error: err instanceof Error ? err.message : String(err) });
    await telegram.notifyError('scraper', `Indeed failed: ${err instanceof Error ? err.message : String(err)}`);
  }

  // StepStone
  try {
    const jobs = await scrapeStepstone({ keywords: searchKeywords, location: searchLocation });
    const inserted = repos.jobs.bulkUpsert(jobs);
    totalNew += inserted;
    await telegram.notifyScrapeSummary(inserted, 'StepStone');
  } catch (err) {
    logger.error('StepStone scrape failed', { error: err instanceof Error ? err.message : String(err) });
    await telegram.notifyError('scraper', `StepStone failed: ${err instanceof Error ? err.message : String(err)}`);
  }

  logger.info('Daily scrape complete', { totalNew });

  // Immediately trigger CV tailoring pipeline for all new jobs
  if (totalNew > 0) {
    await processPendingJobs(repos, telegram, masterCv, apiKey, pdfOutputDir);
  }
}

async function runStaleCleanup(repos: Repositories): Promise<void> {
  const changed = repos.jobs.markStaleOlderThan(14);
  logger.info('Stale cleanup complete', { markedStale: changed });
}

async function runLogCleanup(repos: Repositories): Promise<void> {
  const purged = repos.logs.purgeOlderThan(90);
  logger.info('Log cleanup complete', { purged });
}
