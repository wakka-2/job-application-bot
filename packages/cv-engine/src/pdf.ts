import { chromium } from 'playwright';
import { mkdirSync } from 'fs';
import { dirname } from 'path';
import { createLogger } from '@job-bot/shared';
import type { CV } from './schema.js';

const logger = createLogger('tailor');

export async function renderCVtoPdf(cv: CV, outputPath: string): Promise<void> {
  mkdirSync(dirname(outputPath), { recursive: true });

  const browser = await chromium.launch({ headless: true });
  try {
    const page = await browser.newPage();
    await page.setContent(buildHtmlTemplate(cv), { waitUntil: 'networkidle' });
    await page.pdf({
      path: outputPath,
      format: 'A4',
      printBackground: true,
      margin: { top: '15mm', bottom: '15mm', left: '15mm', right: '15mm' },
    });
    logger.info('PDF rendered', { path: outputPath });
  } finally {
    await browser.close();
  }
}

function buildHtmlTemplate(cv: CV): string {
  const skillBadge = (s: string) =>
    `<span style="display:inline-block;background:#f0f4ff;color:#2563eb;border-radius:4px;padding:2px 8px;margin:2px;font-size:12px;">${esc(s)}</span>`;

  const experienceBlocks = cv.experience
    .map(
      (e) => `
      <div style="margin-bottom:16px;">
        <div style="display:flex;justify-content:space-between;align-items:baseline;">
          <strong style="font-size:14px;">${esc(e.role)}</strong>
          <span style="color:#6b7280;font-size:12px;">${esc(e.period)}</span>
        </div>
        <div style="color:#374151;font-size:13px;margin-bottom:4px;">${esc(e.company)}${e.location ? ` · ${esc(e.location)}` : ''}</div>
        <ul style="margin:4px 0 0 16px;padding:0;">
          ${e.bullets.map((b) => `<li style="font-size:12.5px;margin-bottom:3px;">${esc(b)}</li>`).join('')}
        </ul>
        ${e.tags.length ? `<div style="margin-top:4px;">${e.tags.map(skillBadge).join('')}</div>` : ''}
      </div>`,
    )
    .join('');

  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<style>
  * { box-sizing: border-box; margin: 0; padding: 0; }
  body { font-family: 'Helvetica Neue', Arial, sans-serif; color: #111827; font-size: 13px; line-height: 1.5; }
  h2 { font-size: 13px; text-transform: uppercase; letter-spacing: .05em; color: #2563eb; border-bottom: 1px solid #e5e7eb; padding-bottom: 4px; margin: 16px 0 10px; }
</style>
</head>
<body>
  <!-- Header -->
  <div style="border-bottom:2px solid #2563eb;padding-bottom:12px;margin-bottom:4px;">
    <h1 style="font-size:22px;font-weight:700;">${esc(cv.personal.name)}</h1>
    <div style="font-size:14px;color:#374151;margin:2px 0;">${esc(cv.personal.title)}</div>
    <div style="font-size:12px;color:#6b7280;margin-top:4px;">
      ${esc(cv.personal.email)}
      ${cv.personal.phone ? ` · ${esc(cv.personal.phone)}` : ''}
      · ${esc(cv.personal.location)}
      ${cv.personal.linkedin ? ` · <a href="${esc(cv.personal.linkedin)}" style="color:#2563eb;">${esc(cv.personal.linkedin)}</a>` : ''}
      ${cv.personal.github ? ` · <a href="${esc(cv.personal.github)}" style="color:#2563eb;">${esc(cv.personal.github)}</a>` : ''}
    </div>
  </div>

  <!-- Summary -->
  <h2>Profile</h2>
  <p style="font-size:12.5px;color:#374151;">${esc(cv.personal.summary)}</p>

  <!-- Skills -->
  <h2>Skills</h2>
  <div>
    ${[...cv.skills.primary, ...cv.skills.secondary, ...cv.skills.tools].map(skillBadge).join('')}
  </div>

  <!-- Experience -->
  <h2>Experience</h2>
  ${experienceBlocks}

  <!-- Education -->
  <h2>Education</h2>
  ${cv.education
    .map(
      (e) =>
        `<div style="margin-bottom:8px;">
          <strong>${esc(e.degree)}${e.field ? ` in ${esc(e.field)}` : ''}</strong> — ${esc(e.institution)} <span style="color:#6b7280;">(${e.year})</span>
        </div>`,
    )
    .join('')}

  <!-- Languages -->
  <h2>Languages</h2>
  <div>
    ${cv.languages.map((l) => `<span style="margin-right:16px;"><strong>${esc(l.language)}</strong> <span style="color:#6b7280;">${esc(l.level)}</span></span>`).join('')}
  </div>

  ${
    cv.certifications?.length
      ? `<h2>Certifications</h2><ul style="margin-left:16px;">${cv.certifications.map((c) => `<li style="font-size:12.5px;">${esc(c)}</li>`).join('')}</ul>`
      : ''
  }
</body>
</html>`;
}

function esc(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}
