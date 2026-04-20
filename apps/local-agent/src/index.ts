/**
 * Local Agent — runs on YOUR PC (not the VPS).
 *
 * Listens for Telegram commands from the bot and opens a pre-filled
 * LinkedIn Easy Apply form in your local browser.
 * You only need to click Submit.
 *
 * Run: pnpm start (inside apps/local-agent)
 * Requires .env with the same TELEGRAM_BOT_TOKEN + TELEGRAM_CHAT_ID as the VPS bot.
 * Requires LINKEDIN_PROFILE_DIR in .env (path to persistent browser profile).
 */

import { z } from 'zod';
import TelegramBot from 'node-telegram-bot-api';
import { createLogger } from '@job-bot/shared';
import { prepareLinkedInApply } from './linkedin-apply.js';

const logger = createLogger('telegram');

const EnvSchema = z.object({
  TELEGRAM_BOT_TOKEN: z.string().min(1),
  TELEGRAM_CHAT_ID: z.string().min(1),
  LINKEDIN_PROFILE_DIR: z.string().default('./linkedin-profile'),
  // Bot API base URL — point to the VPS bot's API server for job data
  BOT_API_URL: z.string().url().default('http://localhost:3001'),
});

const env = EnvSchema.parse(process.env);

const bot = new TelegramBot(env.TELEGRAM_BOT_TOKEN, { polling: true });

// Track which job is currently open in the browser
let activeJobId: string | null = null;

async function notify(message: string): Promise<void> {
  await bot.sendMessage(env.TELEGRAM_CHAT_ID, message, { parse_mode: 'Markdown' });
}

// ─── /submit command ──────────────────────────────────────────────────────────
// Sent by the VPS bot when a LinkedIn job is approved.
// Format: /submit_<jobId>

bot.onText(/\/submit_(.+)/, async (_msg, match) => {
  const jobId = match?.[1];
  if (!jobId) return;

  if (activeJobId) {
    await notify(`⚠️ Already have an active LinkedIn application open (job ${activeJobId}).\nType /done_${activeJobId} or /cancel_${activeJobId} first.`);
    return;
  }

  logger.info('LinkedIn submit requested', { jobId });
  await notify(`🔄 Opening LinkedIn Easy Apply for job \`${jobId}\`...`);

  // Fetch job data from VPS API
  let jobData: { url: string; title: string; company: string; cv_json?: string } | null = null;
  try {
    const res = await fetch(`${env.BOT_API_URL}/api/jobs/${jobId}/cv`);
    if (res.ok) {
      const cv = (await res.json()) as { cv_json: string };
      const jobRes = await fetch(`${env.BOT_API_URL}/api/jobs?status=approved`);
      const jobs = (await jobRes.json()) as Array<{ id: string; url: string; title: string; company: string }>;
      const job = jobs.find((j) => j.id === jobId);
      if (job) {
        jobData = { ...job, cv_json: cv.cv_json };
      }
    }
  } catch (err) {
    logger.error('Failed to fetch job from API', { error: err instanceof Error ? err.message : String(err) });
  }

  if (!jobData) {
    await notify(`❌ Could not fetch job data for \`${jobId}\`. Is the VPS bot running?`);
    return;
  }

  // Parse CV for contact details
  let cvData: Record<string, unknown> = {};
  try {
    const parsed = JSON.parse(jobData.cv_json ?? '{}') as { personal?: Record<string, unknown> };
    cvData = parsed.personal ?? {};
  } catch {
    // proceed with empty cvData — form will just need manual filling
  }

  const result = await prepareLinkedInApply(
    jobData.url,
    env.LINKEDIN_PROFILE_DIR,
    cvData,
  );

  if (result.ready) {
    activeJobId = jobId;
    await notify(
      `✅ *LinkedIn form is ready*\n` +
        `${esc(jobData.title)} @ ${esc(jobData.company)}\n\n` +
        `Review the form, then click *Submit* in the browser.\n\n` +
        `When done: /done\\_${jobId}\n` +
        `To cancel: /cancel\\_${jobId}`,
    );
  } else {
    await notify(`❌ Pre-fill failed: ${result.message}`);
  }
});

// ─── /done_<jobId> — mark as submitted ───────────────────────────────────────

bot.onText(/\/done_(.+)/, async (_msg, match) => {
  const jobId = match?.[1];
  if (!jobId) return;

  try {
    await fetch(`${env.BOT_API_URL}/api/jobs/${jobId}/status`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ status: 'applied' }),
    });
    await notify(`✅ Marked as *applied*: job \`${jobId}\``);
  } catch {
    await notify(`❌ Could not update job status — update manually via dashboard.`);
  }

  if (activeJobId === jobId) activeJobId = null;
});

// ─── /cancel_<jobId> ─────────────────────────────────────────────────────────

bot.onText(/\/cancel_(.+)/, async (_msg, match) => {
  const jobId = match?.[1];
  if (!jobId) return;
  if (activeJobId === jobId) activeJobId = null;
  await notify(`↩️ Cancelled application for job \`${jobId}\``);
});

// ─── /agent_status ───────────────────────────────────────────────────────────

bot.onText(/\/agent_status/, async () => {
  const status = activeJobId
    ? `🔄 Active: job \`${activeJobId}\``
    : '✅ Idle — no active LinkedIn application';
  await notify(`*Local Agent Status*\n${status}`);
});

logger.info('Local agent started, polling Telegram');
await notify('💻 *Local agent online*\nReady to handle LinkedIn applications.\nType /agent\\_status to check state.');

function esc(str: string): string {
  return str.replace(/[_*[\]()~`>#+=|{}.!-]/g, '\\$&');
}
