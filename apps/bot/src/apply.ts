import { createTransport } from 'nodemailer';
import { readFileSync } from 'fs';
import { chromium } from 'playwright-extra';
import StealthPlugin from 'puppeteer-extra-plugin-stealth';
import { createLogger, delay } from '@job-bot/shared';
import type { Job, ApplicationMethod } from '@job-bot/shared';
import type { Repositories } from '@job-bot/db';
import type { TelegramService } from './telegram.js';

chromium.use(StealthPlugin());

const logger = createLogger('apply');

// ─── Rate limits per platform ─────────────────────────────────────────────────

const RATE_LIMITS: Record<string, { dailyMax: number; interSubmitMs: [number, number] }> = {
  stepstone:  { dailyMax: 15, interSubmitMs: [8 * 60_000,  15 * 60_000] },
  indeed:     { dailyMax: 20, interSubmitMs: [5 * 60_000,  10 * 60_000] },
  email:      { dailyMax: 30, interSubmitMs: [3 * 60_000,   8 * 60_000] },
  linkedin:   { dailyMax:  8, interSubmitMs: [12 * 60_000, 20 * 60_000] },
};

// ─── Apply dispatcher ─────────────────────────────────────────────────────────

export async function applyToJob(
  job: Job,
  cvVersionId: string,
  pdfPath: string,
  repos: Repositories,
  telegram: TelegramService,
  emailConfig: EmailConfig,
): Promise<void> {
  const todayCount = repos.applications.countToday();
  const limit = RATE_LIMITS[job.platform] ?? RATE_LIMITS['email']!;

  if (todayCount >= limit.dailyMax) {
    logger.warn('Daily apply limit reached', { platform: job.platform, count: todayCount });
    await telegram.notify(`⚠️ Daily apply limit reached for ${job.platform} (${todayCount}). Job queued for tomorrow.`);
    return;
  }

  try {
    let method: ApplicationMethod;

    if (job.apply_method === 'email') {
      await applyViaEmail(job, pdfPath, emailConfig);
      method = 'email';
    } else if (job.platform === 'stepstone' && job.apply_method === 'easy_apply') {
      await applyViaStepstone(job, pdfPath);
      method = 'easy_apply';
    } else if (job.platform === 'linkedin') {
      // LinkedIn is semi-auto — handled by local-agent, not here
      logger.warn('LinkedIn job reached apply engine — should be handled by local-agent', { jobId: job.id });
      return;
    } else {
      // External link — flag for manual
      repos.jobs.updateStatus(job.id, 'rejected');
      await telegram.notify(`🔗 External application required:\n${job.title} @ ${job.company}\n${job.url}`);
      return;
    }

    // Record the application
    repos.applications.create(job.id, cvVersionId, method);
    repos.jobs.updateStatus(job.id, 'applied');
    await telegram.notifyApplied(job);

    // Respect inter-submit delay before next application
    const [minMs, maxMs] = limit.interSubmitMs;
    logger.info('Apply complete, waiting before next', { platform: job.platform });
    await delay(minMs, maxMs);

  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    logger.error('Apply failed', { jobId: job.id, error: msg });
    await telegram.notifyError('apply', `Failed: "${job.title}" @ ${job.company}\n${msg}`);
  }
}

// ─── Email apply ──────────────────────────────────────────────────────────────

export interface EmailConfig {
  host: string;
  port: number;
  secure: boolean;
  user: string;
  pass: string;
  fromName: string;
}

async function applyViaEmail(job: Job, pdfPath: string, cfg: EmailConfig): Promise<void> {
  const transport = createTransport({
    host: cfg.host,
    port: cfg.port,
    secure: cfg.secure,
    auth: { user: cfg.user, pass: cfg.pass },
  });

  // Extract email address from job description heuristically
  const emailMatch = job.description.match(/[\w.+-]+@[\w-]+\.[a-zA-Z]{2,}/);
  const toAddress = emailMatch?.[0];

  if (!toAddress) {
    throw new Error('No email address found in job description');
  }

  const cvBuffer = readFileSync(pdfPath);

  await transport.sendMail({
    from: `"${cfg.fromName}" <${cfg.user}>`,
    to: toAddress,
    subject: `Application: ${job.title}`,
    text: buildEmailBody(job),
    attachments: [
      {
        filename: 'CV.pdf',
        content: cvBuffer,
        contentType: 'application/pdf',
      },
    ],
  });

  logger.info('Email application sent', { to: toAddress, jobId: job.id });
}

function buildEmailBody(job: Job): string {
  return `Dear Hiring Team,

I am writing to express my interest in the ${job.title} position at ${job.company}.

Please find my tailored CV attached. I would welcome the opportunity to discuss how my experience aligns with your requirements.

Best regards`;
}

// ─── StepStone Easy Apply ─────────────────────────────────────────────────────

async function applyViaStepstone(job: Job, pdfPath: string): Promise<void> {
  const browser = await chromium.launch({ headless: true });

  try {
    const context = await browser.newContext({
      locale: 'de-DE',
      userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/120.0.0.0 Safari/537.36',
    });
    const page = await context.newPage();

    await page.goto(job.url, { waitUntil: 'domcontentloaded', timeout: 30_000 });
    await delay(1200, 2500);

    // Click the apply button
    const applyBtn = page.locator('[data-testid="apply-button"], button:has-text("Bewerben"), button:has-text("Jetzt bewerben")').first();
    if (!(await applyBtn.isVisible({ timeout: 8000 }))) {
      throw new Error('Apply button not found — page layout may have changed');
    }

    await applyBtn.click();
    await delay(1500, 2500);

    // Upload CV if a file input appears
    const fileInput = page.locator('input[type="file"]').first();
    if (await fileInput.isVisible({ timeout: 5000 }).catch(() => false)) {
      await fileInput.setInputFiles(pdfPath);
      await delay(1000, 2000);
    }

    // Submit
    const submitBtn = page.locator('[data-testid="submit-button"], button[type="submit"]:has-text("Senden"), button:has-text("Bewerbung absenden")').first();
    if (!(await submitBtn.isVisible({ timeout: 8000 }))) {
      throw new Error('Submit button not found after upload');
    }

    await submitBtn.click();
    await delay(2000, 3000);

    // Confirm success by checking for confirmation text
    const confirmed = await page.locator(':has-text("Bewerbung erfolgreich"), :has-text("erfolgreich gesendet"), :has-text("Thank you")').isVisible({ timeout: 10_000 }).catch(() => false);
    if (!confirmed) {
      logger.warn('StepStone confirmation text not detected — application may or may not have submitted', { jobId: job.id });
    }

    await context.close();
  } finally {
    await browser.close();
  }

  logger.info('StepStone application submitted', { jobId: job.id });
}

// ─── Approved jobs runner ─────────────────────────────────────────────────────

export async function runApprovedJobs(
  repos: Repositories,
  telegram: TelegramService,
  emailConfig: EmailConfig,
): Promise<void> {
  const approved = repos.jobs.findByStatus('approved');
  const nonLinkedIn = approved.filter((j) => j.platform !== 'linkedin');

  if (nonLinkedIn.length === 0) {
    logger.info('No approved non-LinkedIn jobs to apply to');
    return;
  }

  logger.info('Starting apply run', { count: nonLinkedIn.length });

  for (const job of nonLinkedIn) {
    const cv = repos.cvVersions.latestForJob(job.id);
    if (!cv?.pdf_path) {
      logger.warn('No PDF for approved job, skipping', { jobId: job.id });
      continue;
    }
    await applyToJob(job, cv.id, cv.pdf_path, repos, telegram, emailConfig);
  }
}
