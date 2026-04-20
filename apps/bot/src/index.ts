import { existsSync, readFileSync, mkdirSync } from 'fs';
import { resolve } from 'path';
import { config, createLogger } from '@job-bot/shared';
import { initDb } from '@job-bot/db';
import { CVSchema } from '@job-bot/cv-engine';
import { createTelegramBot } from './telegram.js';
import { startCronJobs } from './cron.js';
import { startApiServer } from './api.js';
import { processPendingJobs } from './pipeline.js';
import { runApprovedJobs } from './apply.js';
import type { EmailConfig } from './apply.js';

const logger = createLogger('cron');

async function main(): Promise<void> {
  logger.info('Job Application Bot starting', { env: config.NODE_ENV });

  // Ensure data directories exist
  mkdirSync(resolve(config.DATABASE_PATH, '..'), { recursive: true });
  mkdirSync(config.PDF_OUTPUT_DIR, { recursive: true });

  // Initialize database
  const repos = initDb(config.DATABASE_PATH);
  logger.info('Database ready');

  // Load and validate master CV — required to start
  const cvPath = resolve('./cv.json');
  if (!existsSync(cvPath)) {
    throw new Error(
      `Master CV not found at ${cvPath}.\n` +
        `Run: cp cv.example.json cv.json  — then fill in your details.`,
    );
  }
  const masterCv = CVSchema.parse(JSON.parse(readFileSync(cvPath, 'utf-8')));
  logger.info('Master CV loaded and validated');

  // Email config — only required if email-based applications are used
  const emailConfig: EmailConfig = {
    host: process.env['SMTP_HOST'] ?? 'smtp.gmail.com',
    port: Number(process.env['SMTP_PORT'] ?? 587),
    secure: process.env['SMTP_SECURE'] === 'true',
    user: process.env['SMTP_USER'] ?? '',
    pass: process.env['SMTP_PASS'] ?? '',
    fromName: masterCv.personal.name,
  };

  // Start REST API server for dashboard
  startApiServer(repos);

  // Start Telegram bot
  const telegram = createTelegramBot(config.TELEGRAM_BOT_TOKEN, config.TELEGRAM_CHAT_ID, repos);
  await telegram.notify('🤖 *Job Bot started*\nType /status for stats · /pending to review jobs');

  // Search configuration — customize to your target roles
  const searchKeywords = [
    'Senior Frontend Developer',
    'React Engineer',
    'TypeScript Developer',
    'Fullstack Engineer',
  ];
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
    emailConfig,
  });

  // On startup: process any new jobs left over from a previous run
  const pendingNew = repos.jobs.findByStatus('new').length;
  if (pendingNew > 0) {
    logger.info('Processing leftover new jobs from previous run', { count: pendingNew });
    await processPendingJobs(repos, telegram, masterCv, config.ANTHROPIC_API_KEY, config.PDF_OUTPUT_DIR);
  }

  // On startup: apply to any jobs already approved before restart
  const pendingApproved = repos.jobs.findByStatus('approved').length;
  if (pendingApproved > 0) {
    logger.info('Applying to pre-approved jobs from previous run', { count: pendingApproved });
    await runApprovedJobs(repos, telegram, emailConfig);
  }

  logger.info('Bot running — waiting for cron triggers and Telegram commands');

  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

function shutdown(): void {
  logger.info('Shutting down gracefully');
  process.exit(0);
}

main().catch((err: unknown) => {
  console.error('Fatal startup error:', err);
  process.exit(1);
});
