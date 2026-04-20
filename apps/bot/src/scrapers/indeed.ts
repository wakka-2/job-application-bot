import * as cheerio from 'cheerio';
import { createLogger, parseRemote, delay } from '@job-bot/shared';
import type { ScrapedJob } from '@job-bot/shared';

const logger = createLogger('scraper');
const BASE_URL = 'https://de.indeed.com';

export interface IndeedScraperOptions {
  keywords: string[];
  location?: string;
  maxPages?: number;
  remoteOnly?: boolean;
}

export async function scrapeIndeed(options: IndeedScraperOptions): Promise<ScrapedJob[]> {
  const { keywords, location = 'Deutschland', maxPages = 3, remoteOnly = false } = options;
  const results: ScrapedJob[] = [];
  const seen = new Set<string>();

  for (const keyword of keywords) {
    for (let page = 0; page < maxPages; page++) {
      await delay(1500, 3500);

      try {
        const params = new URLSearchParams({
          q: keyword,
          l: location,
          start: String(page * 10),
          ...(remoteOnly ? { remotejob: '1' } : {}),
        });

        const res = await fetch(`${BASE_URL}/jobs?${params}`, {
          headers: {
            'User-Agent':
              'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/120.0.0.0 Safari/537.36',
            'Accept-Language': 'de-DE,de;q=0.9,en;q=0.8',
            Accept: 'text/html,application/xhtml+xml',
          },
        });

        if (!res.ok) {
          logger.warn('Indeed fetch failed', { status: res.status, keyword, page });
          break;
        }

        const html = await res.text();
        const $ = cheerio.load(html);
        let pageCount = 0;

        $('[data-jk]').each((_i, el) => {
          const jk = $(el).attr('data-jk');
          if (!jk || seen.has(jk)) return;
          seen.add(jk);

          const title = $(el).find('[data-testid="job-title"] span').text().trim();
          const company = $(el).find('[data-testid="company-name"]').text().trim();
          const locationText = $(el).find('[data-testid="text-location"]').text().trim();
          const snippet = $(el).find('.job-snippet').text().trim();

          if (!title || !company) return;

          const url = `${BASE_URL}/viewjob?jk=${jk}`;
          results.push({
            platform: 'indeed',
            platform_id: jk,
            title,
            company,
            location: locationText,
            remote: parseRemote(locationText + ' ' + title),
            description: snippet, // Full description requires detail page fetch
            url,
            apply_method: 'external',
            posted_at: null,
          });
          pageCount++;
        });

        if (pageCount === 0) break;
        logger.info('Indeed page scraped', { keyword, page: page + 1, count: pageCount });
      } catch (err) {
        logger.error('Indeed scrape failed', {
          keyword,
          page,
          error: err instanceof Error ? err.message : String(err),
        });
        break;
      }
    }
  }

  logger.info('Indeed scrape complete', { total: results.length });
  return results;
}
