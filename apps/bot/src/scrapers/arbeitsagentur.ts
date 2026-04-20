import { createLogger, parseRemote, toISO } from '@job-bot/shared';
import type { ScrapedJob } from '@job-bot/shared';

const logger = createLogger('scraper');

// Official Bundesagentur für Arbeit REST API — no auth, no rate limits, no ToS risk
const BASE_URL = 'https://rest.arbeitsagentur.de/jobboerse/jobsuche-service/pc/v4/jobs';

interface AAJob {
  refnr: string;
  titel: string;
  arbeitgeber: string;
  arbeitsort: { ort: string; plz?: string };
  eintrittsdatum?: string;
  aktuelleVeroeffentlichungsdatum: string;
  angebotsart: string;
  externeUrl?: string;
  hauptDkz?: string;
}

interface AAResponse {
  stellenangebote: AAJob[];
  maxErgebnisse: number;
}

export interface AAScraperOptions {
  keywords: string[];
  location?: string;
  radiusKm?: number;
  maxPages?: number;
}

export async function scrapeArbeitsagentur(options: AAScraperOptions): Promise<ScrapedJob[]> {
  const { keywords, location = 'Deutschland', radiusKm = 50, maxPages = 3 } = options;
  const results: ScrapedJob[] = [];

  for (const keyword of keywords) {
    for (let page = 1; page <= maxPages; page++) {
      try {
        const params = new URLSearchParams({
          was: keyword,
          wo: location,
          umkreis: String(radiusKm),
          page: String(page),
          size: '25',
          angebotsart: '1', // only jobs, not internships
        });

        const res = await fetch(`${BASE_URL}?${params}`, {
          headers: {
            'X-API-Key': 'jobboerse-jobsuche',
            Accept: 'application/json',
          },
        });

        if (!res.ok) {
          logger.warn('Arbeitsagentur API error', { status: res.status, keyword });
          break;
        }

        const data = (await res.json()) as AAResponse;
        const jobs = data.stellenangebote ?? [];

        if (jobs.length === 0) break;

        for (const job of jobs) {
          const url = job.externeUrl ?? `https://www.arbeitsagentur.de/jobsuche/jobdetail/${job.refnr}`;
          const location_str = `${job.arbeitsort.ort}${job.arbeitsort.plz ? `, ${job.arbeitsort.plz}` : ''}`;

          results.push({
            platform: 'arbeitsagentur',
            platform_id: job.refnr,
            title: job.titel,
            company: job.arbeitgeber,
            location: location_str,
            remote: parseRemote(job.titel + ' ' + location_str),
            description: job.titel, // Full description requires a second call — see fetchJobDescription
            url,
            apply_method: job.externeUrl ? 'external' : 'easy_apply',
            posted_at: job.aktuelleVeroeffentlichungsdatum ?? null,
          });
        }

        logger.info('Arbeitsagentur page scraped', { keyword, page, count: jobs.length });
      } catch (err) {
        logger.error('Arbeitsagentur scrape failed', {
          keyword,
          page,
          error: err instanceof Error ? err.message : String(err),
        });
        break;
      }
    }
  }

  logger.info('Arbeitsagentur scrape complete', { total: results.length });
  return results;
}

export async function fetchArbeitsagenturDescription(refnr: string): Promise<string> {
  try {
    const res = await fetch(
      `https://rest.arbeitsagentur.de/jobboerse/jobsuche-service/pc/v4/jobdetails/${refnr}`,
      {
        headers: { 'X-API-Key': 'jobboerse-jobsuche', Accept: 'application/json' },
      },
    );
    if (!res.ok) return '';
    const data = (await res.json()) as { stellenbeschreibung?: string };
    return data.stellenbeschreibung ?? '';
  } catch {
    return '';
  }
}
