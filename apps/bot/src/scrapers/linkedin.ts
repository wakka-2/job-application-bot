import { chromium } from 'playwright-extra';
import StealthPlugin from 'puppeteer-extra-plugin-stealth';
import { createLogger, parseRemote, delay } from '@job-bot/shared';
import type { ScrapedJob } from '@job-bot/shared';

chromium.use(StealthPlugin());

const logger = createLogger('scraper');

export interface LinkedInScraperOptions {
  keywords: string[];
  location?: string;
  maxPages?: number;
  // Path to persistent browser profile — critical for session continuity
  profileDir: string;
}

/**
 * LinkedIn scraper — READ ONLY.
 * Only collects job listings, never submits applications.
 * Apply flow is semi-automated: bot prepares, human clicks submit.
 */
export async function scrapeLinkedIn(options: LinkedInScraperOptions): Promise<ScrapedJob[]> {
  const { keywords, location = 'Germany', maxPages = 2, profileDir } = options;
  const results: ScrapedJob[] = [];
  const seen = new Set<string>();

  // Persistent context preserves cookies, localStorage, fingerprint across runs
  const browser = await chromium.launchPersistentContext(profileDir, {
    headless: false, // LinkedIn is hostile to headless — always headed
    locale: 'de-DE',
    viewport: { width: 1280, height: 900 },
    userAgent:
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/120.0.0.0 Safari/537.36',
  });

  try {
    const page = await browser.newPage();

    // Check if already logged in
    await page.goto('https://www.linkedin.com/feed/', { waitUntil: 'domcontentloaded', timeout: 30000 });
    const isLoggedIn = await page.locator('[data-testid="nav-top-secondary"]').isVisible({ timeout: 5000 }).catch(() => false);

    if (!isLoggedIn) {
      logger.error('LinkedIn not logged in. Please log in manually in the persistent browser profile first.');
      return [];
    }

    // Warm session — browse briefly before job searching
    await warmSession(page);

    for (const keyword of keywords) {
      for (let page_num = 0; page_num < maxPages; page_num++) {
        await delay(3000, 6000);

        try {
          const params = new URLSearchParams({
            keywords: keyword,
            location,
            start: String(page_num * 25),
            f_TPR: 'r86400', // last 24 hours
          });

          await page.goto(`https://www.linkedin.com/jobs/search/?${params}`, {
            waitUntil: 'domcontentloaded',
            timeout: 30000,
          });

          await page.waitForSelector('.jobs-search__results-list', { timeout: 15000 });

          const jobs = await page.evaluate(() => {
            const cards = document.querySelectorAll('.jobs-search__results-list li');
            return Array.from(cards).map((card) => ({
              id: card.querySelector('[data-job-id]')?.getAttribute('data-job-id') ?? '',
              title: card.querySelector('.base-search-card__title')?.textContent?.trim() ?? '',
              company: card.querySelector('.base-search-card__subtitle')?.textContent?.trim() ?? '',
              location: card.querySelector('.job-search-card__location')?.textContent?.trim() ?? '',
              url: (card.querySelector('a.base-card__full-link') as HTMLAnchorElement)?.href ?? '',
            }));
          });

          let pageCount = 0;
          for (const job of jobs) {
            if (!job.id || !job.title || seen.has(job.id)) continue;
            seen.add(job.id);

            results.push({
              platform: 'linkedin',
              platform_id: job.id,
              title: job.title,
              company: job.company,
              location: job.location,
              remote: parseRemote(job.location + ' ' + job.title),
              description: '', // Fetched separately to avoid per-listing page loads
              url: job.url,
              apply_method: 'easy_apply',
              posted_at: null,
            });
            pageCount++;
          }

          if (pageCount === 0) break;
          logger.info('LinkedIn page scraped', { keyword, page: page_num + 1, count: pageCount });
        } catch (err) {
          logger.error('LinkedIn page failed', {
            keyword,
            page: page_num,
            error: err instanceof Error ? err.message : String(err),
          });
          break;
        }
      }
    }

    await page.close();
  } finally {
    await browser.close();
  }

  logger.info('LinkedIn scrape complete', { total: results.length });
  return results;
}

/** Browse feed briefly to mimic natural session behavior before job searching */
async function warmSession(page: import('playwright').Page): Promise<void> {
  try {
    await page.goto('https://www.linkedin.com/feed/', { waitUntil: 'domcontentloaded', timeout: 20000 });
    await delay(2000, 4000);
    // Scroll feed a couple of times
    await page.evaluate(() => window.scrollBy(0, 400));
    await delay(1000, 2000);
    await page.evaluate(() => window.scrollBy(0, 400));
    await delay(1500, 3000);
  } catch {
    // Non-fatal — proceed to job search even if warm fails
  }
}

/**
 * Semi-automated LinkedIn apply:
 * Bot navigates to job page and pre-fills Easy Apply fields.
 * Human confirms and clicks the final Submit button.
 */
export async function prepareLinkedInApply(
  jobUrl: string,
  profileDir: string,
  cvData: Record<string, unknown>,
): Promise<{ ready: boolean; message: string }> {
  const browser = await chromium.launchPersistentContext(profileDir, {
    headless: false,
    viewport: { width: 1280, height: 900 },
  });

  try {
    const page = await browser.newPage();
    await page.goto(jobUrl, { waitUntil: 'domcontentloaded', timeout: 30000 });

    const applyBtn = page.locator('[data-control-name="jobdetails_topcard_inapply"]').first();
    const isEasyApply = await applyBtn.isVisible({ timeout: 5000 }).catch(() => false);

    if (!isEasyApply) {
      return { ready: false, message: 'No Easy Apply button found — manual application required' };
    }

    await delay(800, 1500);
    await applyBtn.click();
    await delay(1200, 2000);

    // Fill contact fields if present
    const nameField = page.locator('input[name="firstName"], input[id*="firstName"]').first();
    if (await nameField.isVisible({ timeout: 3000 }).catch(() => false)) {
      const name = String(cvData['name'] ?? '');
      const [firstName, ...rest] = name.split(' ');
      await fillField(page, 'input[id*="firstName"]', firstName ?? '');
      await fillField(page, 'input[id*="lastName"]', rest.join(' '));
      await fillField(page, 'input[id*="phoneNumber"]', String(cvData['phone'] ?? ''));
    }

    logger.info('LinkedIn Easy Apply form pre-filled', { jobUrl });
    return { ready: true, message: 'Form pre-filled. Please review and click Submit.' };
  } catch (err) {
    logger.error('LinkedIn pre-fill failed', { error: err instanceof Error ? err.message : String(err) });
    return { ready: false, message: 'Pre-fill failed — see logs' };
  }
  // Browser stays open intentionally — user needs to interact with it
}

async function fillField(page: import('playwright').Page, selector: string, value: string): Promise<void> {
  try {
    const field = page.locator(selector).first();
    if (!(await field.isVisible({ timeout: 2000 }))) return;
    await field.click();
    await delay(200, 500);
    await field.fill(value);
    await delay(300, 700);
  } catch {
    // Non-fatal — field may not exist on this form variant
  }
}
