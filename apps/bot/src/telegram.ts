import TelegramBot from 'node-telegram-bot-api';
import { createLogger } from '@job-bot/shared';
import type { Job } from '@job-bot/shared';
import type { Repositories } from '@job-bot/db';

const logger = createLogger('telegram');

export function createTelegramBot(token: string, chatId: string, repos: Repositories) {
  const bot = new TelegramBot(token, { polling: true });

  // ─── Outbound helpers ───────────────────────────────────────────────────────

  async function notify(message: string): Promise<void> {
    try {
      await bot.sendMessage(chatId, message, { parse_mode: 'Markdown' });
    } catch (err) {
      logger.error('Telegram send failed', { error: err instanceof Error ? err.message : String(err) });
    }
  }

  async function notifyJobReady(job: Job, matchScore: number, cvVersionId: string): Promise<void> {
    const remoteLabel = job.remote === 2 ? '🏠 Remote' : job.remote === 1 ? '🔀 Hybrid' : '🏢 Onsite';
    const scoreEmoji = matchScore >= 0.7 ? '🟢' : matchScore >= 0.5 ? '🟡' : '🔴';

    const keyboard = {
      inline_keyboard: [
        [
          { text: '✅ Approve', callback_data: `approve:${job.id}:${cvVersionId}` },
          { text: '❌ Reject', callback_data: `reject:${job.id}` },
        ],
        [{ text: '👁 View on web', url: job.url }],
      ],
    };

    await bot.sendMessage(
      chatId,
      `*${esc(job.title)}*\n` +
        `🏢 ${esc(job.company)} · ${esc(job.location)}\n` +
        `${remoteLabel} · ${job.platform}\n` +
        `${scoreEmoji} Match: ${Math.round(matchScore * 100)}%`,
      { parse_mode: 'Markdown', reply_markup: keyboard },
    );
  }

  async function notifyScrapeSummary(newCount: number, platform: string): Promise<void> {
    await notify(`🔍 *Scrape complete*\nPlatform: ${platform}\nNew listings: ${newCount}`);
  }

  async function notifyApplied(job: Job): Promise<void> {
    await notify(`✅ *Applied*\n${esc(job.title)} @ ${esc(job.company)}\n${job.url}`);
  }

  async function notifyError(module: string, message: string): Promise<void> {
    await notify(`🚨 *Error in ${module}*\n${esc(message)}`);
  }

  // ─── LinkedIn semi-auto: notify with submit instructions ───────────────────

  async function notifyLinkedInReady(job: Job): Promise<void> {
    await notify(
      `🔗 *LinkedIn application ready*\n` +
        `${esc(job.title)} @ ${esc(job.company)}\n\n` +
        `Form is pre-filled in your browser.\n` +
        `Please review and click *Submit*.\n\n` +
        `Type /submitted_${job.id} when done, or /skip_${job.id} to cancel.`,
    );
  }

  // ─── Commands ───────────────────────────────────────────────────────────────

  bot.onText(/\/status/, async () => {
    const counts = repos.jobs.countByStatus();
    const todayApps = repos.applications.countToday();
    const weekApps = repos.applications.countThisWeek();

    const lines = [
      '*📊 Bot Status*',
      `New jobs: ${counts['new'] ?? 0}`,
      `Queued for review: ${counts['queued'] ?? 0}`,
      `Applied today: ${todayApps}`,
      `Applied this week: ${weekApps}`,
    ];
    await notify(lines.join('\n'));
  });

  bot.onText(/\/pending/, async () => {
    const queued = repos.jobs.findByStatus('queued').slice(0, 5);
    if (queued.length === 0) {
      await notify('No jobs pending review.');
      return;
    }
    for (const job of queued) {
      const cv = repos.cvVersions.latestForJob(job.id);
      if (cv) {
        await notifyJobReady(job, cv.match_score ?? 0, cv.id);
      }
    }
  });

  bot.onText(/\/skip_(.+)/, async (_msg, match) => {
    const jobId = match?.[1];
    if (!jobId) return;
    repos.jobs.updateStatus(jobId, 'rejected');
    await notify(`❌ Skipped job ${jobId}`);
  });

  bot.onText(/\/submitted_(.+)/, async (_msg, match) => {
    const jobId = match?.[1];
    if (!jobId) return;
    const job = repos.jobs.findById(jobId);
    const cv = job ? repos.cvVersions.latestForJob(jobId) : undefined;
    if (job && cv) {
      repos.applications.create(jobId, cv.id, 'manual');
      repos.jobs.updateStatus(jobId, 'applied');
      await notify(`✅ Marked as applied: ${job.title} @ ${job.company}`);
    }
  });

  // ─── Inline keyboard callbacks ─────────────────────────────────────────────

  bot.on('callback_query', async (query) => {
    const data = query.data ?? '';
    await bot.answerCallbackQuery(query.id);

    if (data.startsWith('approve:')) {
      const [, jobId, cvVersionId] = data.split(':');
      if (!jobId || !cvVersionId) return;

      const job = repos.jobs.findById(jobId);
      if (!job) return;

      repos.jobs.updateStatus(jobId, 'approved');

      if (job.platform === 'linkedin') {
        await notifyLinkedInReady(job);
      } else {
        // Non-LinkedIn: bot handles apply automatically (queued for apply engine)
        await notify(`✅ Approved: *${esc(job.title)}* @ ${esc(job.company)}\nQueued for automated apply.`);
      }
    }

    if (data.startsWith('reject:')) {
      const [, jobId] = data.split(':');
      if (!jobId) return;
      repos.jobs.updateStatus(jobId, 'rejected');
      await notify(`❌ Rejected.`);
    }
  });

  logger.info('Telegram bot started, polling for commands');

  return {
    notify,
    notifyJobReady,
    notifyScrapeSummary,
    notifyApplied,
    notifyError,
    notifyLinkedInReady,
    bot,
  };
}

export type TelegramService = ReturnType<typeof createTelegramBot>;

function esc(str: string): string {
  return str.replace(/[_*[\]()~`>#+=|{}.!-]/g, '\\$&');
}
