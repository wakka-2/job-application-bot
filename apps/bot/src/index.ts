import { existsSync, readFileSync, mkdirSync } from 'fs';
import { resolve } from 'path';
import { config, createLogger } from '@job-bot/shared';
import { initDb } from '@job-bot/db';
import { CVSchema } from '@job-bot/cv-engine';
import { createTelegramBot } from './telegram.js';
import { startCronJobs } from './cron.js';
import { processPendingJobs } from './pipeline.js';

const logger = createLogger('cron');

async function main(): Promise<void> {
  logger.info('Job Application Bot starting', { env: config.NODE_ENV });

  // Ensure required directories exist
  mkdirSync(resolve(config.DATABASE_PATH, '..'), { recursive: true });
  mkdirSync(config.PDF_OUTPUT_DIR, { recursive: true });

  // Initialize database
  const repos = initDb(config.DATABASE_PATH);
  logger.info('Database ready');

  // Load and validate master CV
  const cvPath = resolve('./cv.json');
  if (!existsSync(cvPath)) {
    throw new Error(
      `Master CV not found at ${cvPath}. ` +
        `Copy cv.example.json to cv.json and fill in your details.`,
    );
  }
  const masterCv = CVSchema.parse(JSON.parse(readFileSync(cvPath, 'utf-8')));
  logger.info('Master CV loaded and validated');

  // Start Telegram bot
  const telegram = createTelegramBot(config.TELEGRAM_BOT_TOKEN, config.TELEGRAM_CHAT_ID, repos);
  await telegram.notify('🤖 *Job Bot started*\nType /status for current stats, /pending to review queued jobs.');

  // Search configuration — customize these to your target roles
  const searchKeywords = ['Senior Frontend Developer', 'React Engineer', 'TypeScript Developer', 'Fullstack Engineer'];
  const searchLocation = 'Deutschland';
  const linkedInProfileDir = resolve('./linkedin-profile');

  // Start scheduled cron jobs
  startCronJobs({
    repos,
    telegram,
    masterCv,
    apiKey: config.ANTHROPIC_API_KEY,
    pdfOutputDir: config.PDF_OUTPUT_DIR,
    linkedInProfileDir,
    searchKeywords,
    searchLocation,
  });

  // On startup, process any jobs that were scraped but not yet tailored (e.g., after a crash)
  const pendingCount = repos.jobs.findByStatus('new').length;
  if (pendingCount > 0) {
    logger.info('Processing jobs left over from previous run', { count: pendingCount });
    await processPendingJobs(repos, telegram, masterCv, config.ANTHROPIC_API_KEY, config.PDF_OUTPUT_DIR);
  }

  logger.info('Bot running. Waiting for cron triggers and Telegram commands.');

  // Graceful shutdown
  process.on('SIGINT', () => {
    logger.info('Shutting down gracefully');
    process.exit(0);
  });
  process.on('SIGTERM', () => {
    logger.info('Shutting down gracefully');
    process.exit(0);
  });
}

main().catch((err) => {
  console.error('Fatal startup error:', err);
  process.exit(1);
});
