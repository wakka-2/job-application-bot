import { chromium } from 'playwright-extra';
import StealthPlugin from 'puppeteer-extra-plugin-stealth';
import { createLogger, parseRemote, delay } from '@job-bot/shared';
import type { ScrapedJob } from '@job-bot/shared';

chromium.use(StealthPlugin());

const logger = createLogger('scraper');
const BASE_URL = 'https://www.stepstone.de';

export interface StepstoneScraperOptions {
  keywords: string[];
  location?: string;
  maxPages?: number;
}

export async function scrapeStepstone(options: StepstoneScraperOptions): Promise<ScrapedJob[]> {
  const { keywords, location = 'Deutschland', maxPages = 3 } = options;
  const results: ScrapedJob[] = [];
  const seen = new Set<string>();

  const browser = await chromium.launch({ headless: true });

  try {
    const context = await browser.newContext({
      locale: 'de-DE',
      userAgent:
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/120.0.0.0 Safari/537.36',
    });

    for (const keyword of keywords) {
      for (let page = 1; page <= maxPages; page++) {
        await delay(1500, 3500);

        try {
          const encodedKeyword = encodeURIComponent(keyword);
          const encodedLocation = encodeURIComponent(location);
          const url = `${BASE_URL}/work/jobs/in-${encodedLocation}?q=${encodedKeyword}&p=${page}`;

          const browserPage = await context.newPage();
          await browserPage.goto(url, { waitUntil: 'domcontentloaded', timeout: 30000 });

          // Dismiss cookie banner if present
          await browserPage.locator('[data-testid="ccmgt_explicit_accept"]').click({ timeout: 3000 }).catch(() => {});

          await browserPage.waitForSelector('[data-testid="job-item"]', { timeout: 15000 });

          const jobs = await browserPage.evaluate(() => {
            const items = document.querySelectorAll('[data-testid="job-item"]');
            return Array.from(items).map((el) => ({
              id: el.getAttribute('data-jobid') ?? '',
              title: el.querySelector('[data-testid="job-item-title"]')?.textContent?.trim() ?? '',
              company: el.querySelector('[data-testid="job-item-company-name"]')?.textContent?.trim() ?? '',
              location: el.querySelector('[data-testid="job-item-location"]')?.textContent?.trim() ?? '',
              url: (el.querySelector('a[href]') as HTMLAnchorElement)?.href ?? '',
              snippet: el.querySelector('[data-testid="job-item-description"]')?.textContent?.trim() ?? '',
            }));
          });

          let pageCount = 0;
          for (const job of jobs) {
            if (!job.id || !job.title || seen.has(job.id)) continue;
            seen.add(job.id);

            results.push({
              platform: 'stepstone',
              platform_id: job.id,
              title: job.title,
              company: job.company,
              location: job.location,
              remote: parseRemote(job.location + ' ' + job.title),
              description: job.snippet,
              url: job.url,
              apply_method: 'easy_apply',
              posted_at: null,
            });
            pageCount++;
          }

          await browserPage.close();

          if (pageCount === 0) break;
          logger.info('StepStone page scraped', { keyword, page, count: pageCount });
        } catch (err) {
          logger.error('StepStone page failed', {
            keyword,
            page,
            error: err instanceof Error ? err.message : String(err),
          });
          break;
        }
      }
    }

    await context.close();
  } finally {
    await browser.close();
  }

  logger.info('StepStone scrape complete', { total: results.length });
  return results;
}
