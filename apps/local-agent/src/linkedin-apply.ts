import { chromium } from 'playwright-extra';
import StealthPlugin from 'puppeteer-extra-plugin-stealth';
import { createLogger, delay } from '@job-bot/shared';

chromium.use(StealthPlugin());

const logger = createLogger('apply');

export interface ApplyResult {
  ready: boolean;
  message: string;
}

/**
 * Opens the LinkedIn job page in a persistent browser profile,
 * clicks Easy Apply, and pre-fills all form fields it can.
 * The browser stays open — the human clicks Submit.
 */
export async function prepareLinkedInApply(
  jobUrl: string,
  profileDir: string,
  cvData: Record<string, unknown>,
): Promise<ApplyResult> {
  // Persistent context keeps session alive between runs
  const browser = await chromium.launchPersistentContext(profileDir, {
    headless: false,
    viewport: { width: 1280, height: 900 },
    userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/120.0.0.0 Safari/537.36',
  });

  try {
    const page = await browser.newPage();

    // Verify still logged in
    await page.goto('https://www.linkedin.com/feed/', { waitUntil: 'domcontentloaded', timeout: 20_000 });
    const loggedIn = await page.locator('div[data-view-name="feed-tab-content"]').isVisible({ timeout: 5_000 }).catch(() => false);

    if (!loggedIn) {
      await browser.close();
      return {
        ready: false,
        message: 'Not logged in to LinkedIn. Open the browser profile manually and log in, then retry.',
      };
    }

    await page.goto(jobUrl, { waitUntil: 'domcontentloaded', timeout: 30_000 });
    await delay(1500, 2500);

    // Find and click Easy Apply button
    const easyApplyBtn = page
      .locator('button.jobs-apply-button, [aria-label*="Easy Apply"], button:has-text("Easy Apply")')
      .first();

    if (!(await easyApplyBtn.isVisible({ timeout: 8_000 }).catch(() => false))) {
      // Not Easy Apply — open external link in new tab
      const externalBtn = page.locator('button.jobs-apply-button, a[data-control-name="jobdetails_topcard_inapply"]').first();
      if (await externalBtn.isVisible({ timeout: 3_000 }).catch(() => false)) {
        return { ready: false, message: 'This job uses an external application link — apply manually.' };
      }
      return { ready: false, message: 'No apply button found — the listing may have changed.' };
    }

    await easyApplyBtn.click();
    await delay(1500, 2500);

    // Pre-fill fields present on the first modal page
    await fillIfVisible(page, 'input[id*="phoneNumber"], input[name*="phone"]', String(cvData['phone'] ?? ''));

    // Handle multi-step modals — fill each page
    let step = 0;
    const maxSteps = 6;

    while (step < maxSteps) {
      const nextBtn = page.locator('button[aria-label="Continue to next step"], button:has-text("Next")').first();
      const isNextVisible = await nextBtn.isVisible({ timeout: 2_000 }).catch(() => false);

      if (!isNextVisible) break;

      // On each page, fill visible text fields that map to known CV fields
      await fillIfVisible(page, 'input[id*="city"], input[placeholder*="City"]', String(cvData['location'] ?? ''));
      await fillIfVisible(page, 'textarea[id*="summary"], textarea[placeholder*="summary"]', String(cvData['summary'] ?? ''));

      await delay(500, 1000);
      await nextBtn.click();
      await delay(1000, 1800);
      step++;
    }

    logger.info('LinkedIn Easy Apply pre-filled', { jobUrl, steps: step });
    // Browser stays open — user reviews and submits
    return { ready: true, message: `Form pre-filled (${step} steps). Review and click Submit.` };

  } catch (err) {
    await browser.close();
    const msg = err instanceof Error ? err.message : String(err);
    logger.error('LinkedIn pre-fill error', { error: msg });
    return { ready: false, message: msg };
  }
  // Note: browser intentionally NOT closed here — stays open for user interaction
}

async function fillIfVisible(
  page: import('playwright').Page,
  selector: string,
  value: string,
): Promise<void> {
  if (!value) return;
  try {
    const el = page.locator(selector).first();
    if (!(await el.isVisible({ timeout: 1_500 }))) return;
    await el.click();
    await delay(150, 350);
    await el.fill(value);
    await delay(200, 500);
  } catch {
    // Non-fatal — field not present on this form variant
  }
}
