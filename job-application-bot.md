# Job Application Automation Bot — Germany
**Senior Analyst Review & Technical Specification**
*Author: Aiman | Status: Draft | Version: 2.0 | Last Updated: 2026-04-20*

---

## Executive Summary

This document specifies the architecture, database schema, implementation contract, and risk profile for an automated job application system targeting the German job market. The system uses LLM-based CV tailoring, browser automation, and a mandatory human review gate to maximize application quality while eliminating manual toil.

> **Core principle:** Not mass-applying blindly — applying *better and faster* by making each application feel individually tailored. The human review gate is non-negotiable.

---

## System Architecture

```
┌─────────────────────────────────────────────────────────────────┐
│                          ORCHESTRATOR                           │
│              (Node.js 20+ + node-cron + Bull queue)             │
└──────────┬─────────────────┬──────────────────┬─────────────────┘
           │                 │                  │
           ▼                 ▼                  ▼
  ┌──────────────┐  ┌──────────────────┐  ┌──────────────────────┐
  │   Scraper    │  │   CV Tailor      │  │   Apply Engine       │
  │  (Playwright │  │  (Claude API     │  │  (Playwright +       │
  │  + Cheerio)  │  │   + Zod valid.)  │  │   Nodemailer)        │
  └──────┬───────┘  └──────┬───────────┘  └──────────┬───────────┘
         │                 │                         │
         └─────────────────┴─────────────────────────┘
                                   │
                                   ▼
  ┌─────────────────────────────────────────────────────────────┐
  │                   SQLite (better-sqlite3)                    │
  │    jobs | applications | cv_versions | logs | settings       │
  └─────────────────────────────────────────────────────────────┘
```

**Why Bull queue over raw cron:** The orchestrator uses Bull (Redis-backed job queue) so that scraper tasks, tailoring requests, and apply jobs are decoupled, retryable, and observable. If a scraper crashes mid-run, Bull replays it. Raw `node-cron` has no retry semantics.

> **Open question for team:** If Redis is considered too heavy for a solo deployment, `BullMQ` with `ioredis` on the same Hetzner VPS is still <50MB RAM. Alternatively, discuss replacing Bull with a simple in-process queue if single-writer SQLite is the chosen concurrency model (see DB section).

---

## Module Breakdown

### 1. Scraper Module

**Target Platforms (Germany-first):**

| Platform       | Method              | Difficulty | Risk Level | Notes                           |
|----------------|---------------------|------------|------------|---------------------------------|
| StepStone.de   | Playwright          | Medium     | Medium     | Best DE coverage; start here    |
| Indeed.de      | Cheerio (HTML)      | Low        | Low        | Static pages; good volume       |
| LinkedIn       | Playwright          | High       | High       | Easy Apply; aggressive bot detection |
| Arbeitsagentur | REST API (official) | Low        | None       | Free, rate-limit-free, gov API  |
| Xing           | Playwright          | High       | High       | DE-specific; strict ToS; defer  |

**Recommended build order:** Arbeitsagentur → Indeed.de → StepStone → LinkedIn → Xing (only if volume demands it)

**Fields extracted per listing:**

| Field             | Type      | Required | Notes                                     |
|-------------------|-----------|----------|-------------------------------------------|
| `platform_id`     | string    | Yes      | Platform-native ID for deduplication      |
| `title`           | string    | Yes      |                                           |
| `company`         | string    | Yes      |                                           |
| `location`        | string    | Yes      | Raw text; parse `remote`/`hybrid` from it |
| `description_raw` | text      | Yes      | Full text for LLM; do not truncate        |
| `skills_required` | string[]  | No       | Parse from JD if platform exposes it      |
| `apply_method`    | enum      | Yes      | `easy_apply \| email \| external`         |
| `posted_at`       | ISO8601   | Yes      | Reject listings older than 14 days        |
| `url`             | string    | Yes      | Canonical URL; used as dedup key          |

**Deduplication strategy:**
Use `(platform + url)` as the unique key. Do not rely on title+company — the same role gets re-posted. On insert, `INSERT OR IGNORE INTO jobs` using the `(platform, url)` unique index.

**Browser instance management:**
One Playwright browser instance per scraper run, shared across all pages. Do not launch a new browser per listing — this is the primary cause of memory exhaustion in scraper bots.

```ts
// Correct: reuse browser across pages
const browser = await chromium.launch();
for (const url of jobUrls) {
  const page = await browser.newPage();
  // scrape...
  await page.close();
}
await browser.close();
```

---

### 2. CV Tailor Module (Claude API)

The highest-value component. Maintains a master CV in structured JSON and generates a targeted version per application.

**Model selection:** Use `claude-sonnet-4-6` — not Opus. Structured JSON rewriting is well within Sonnet's capability. Opus would cost ~5× more per request with no measurable quality difference for this task. At 200 CV tailoring calls/month, the cost difference is €15–20/month.

**Enable prompt caching:** The system prompt is identical across all calls. Cache the system prompt prefix using the `cache_control` parameter. Cache hits cost ~10% of a full prompt token. At high volume, this halves API costs.

**Base CV Schema (with Zod):**

```ts
import { z } from 'zod';

const CVSchema = z.object({
  personal: z.object({
    name: z.string(),
    title: z.string(),
    email: z.string().email(),
    location: z.string(),
    summary: z.string().max(600),
  }),
  experience: z.array(z.object({
    company: z.string(),
    role: z.string(),
    period: z.string(),      // "2022-01 – 2024-06" format
    bullets: z.array(z.string()).min(2).max(6),
    tags: z.array(z.string()),
  })),
  skills: z.object({
    primary: z.array(z.string()),
    secondary: z.array(z.string()),
    tools: z.array(z.string()),
  }),
  education: z.array(z.object({
    institution: z.string(),
    degree: z.string(),
    year: z.number().int(),
  })),
  languages: z.array(z.object({
    language: z.string(),
    level: z.enum(['Native', 'C2', 'C1', 'B2', 'B1', 'A2']),
  })),
});

export type CV = z.infer<typeof CVSchema>;
```

**Tailoring Prompt (production-grade):**

```ts
const SYSTEM_PROMPT = `You are a professional CV consultant specializing in German tech jobs.

Rules:
- NEVER fabricate, invent, or embellish experience, skills, or qualifications
- Only reorder, emphasize, de-emphasize, and adjust tone
- Mirror the job description's language and terminology where truthful
- Use precise, results-oriented German work culture tone
- All bullet points must start with a strong past-tense action verb

Output contract:
- Return ONLY a valid JSON object matching the input schema exactly
- No markdown, no code fences, no commentary — raw JSON only
- If a field cannot be meaningfully tailored, return it unchanged`;

const buildUserPrompt = (jd: string, cv: CV): string => `
Job Description:
---
${jd.slice(0, 6000)} 
---

Base CV (JSON):
---
${JSON.stringify(cv, null, 2)}
---

Return the tailored CV as raw JSON. Prioritize:
1. Rewrite summary to mirror the role's language (max 3 sentences)
2. Reorder skills.primary to front-load keywords from the JD
3. Reorder experience bullets within each role by relevance to JD
4. Do not change dates, company names, or job titles
`;
```

**Output validation and retry:**

```ts
async function tailorCV(jd: string, cv: CV, retries = 2): Promise<CV> {
  for (let attempt = 0; attempt <= retries; attempt++) {
    const response = await anthropic.messages.create({
      model: 'claude-sonnet-4-6',
      max_tokens: 4096,
      system: SYSTEM_PROMPT,
      messages: [{ role: 'user', content: buildUserPrompt(jd, cv) }],
    });

    const raw = response.content[0].type === 'text' ? response.content[0].text : '';
    const parsed = JSON.parse(raw.trim());         // throws on malformed
    const validated = CVSchema.safeParse(parsed);  // schema check

    if (validated.success) return validated.data;
    if (attempt === retries) throw new Error(`CV schema validation failed after ${retries} retries`);
  }
  throw new Error('unreachable');
}
```

**Token budget:** A typical job description is 800–2000 tokens. The base CV JSON is ~500–800 tokens. Total input per call: ~3000–6000 tokens. Output: ~1500–2500 tokens. With caching on the system prompt (~300 tokens), effective cost per call with `claude-sonnet-4-6` is approximately €0.01–0.02.

**PDF generation:** Use Playwright's native `page.pdf()` — do **not** add Puppeteer as a separate dependency. Playwright already installs Chromium; a second browser engine is dead weight.

```ts
const page = await browser.newPage();
await page.setContent(renderCVTemplate(tailoredCV));
await page.pdf({ path: outputPath, format: 'A4', printBackground: true });
```

---

### 3. Review Dashboard (Human Gate)

> **This gate is non-negotiable.** No application is submitted without explicit human approval.

A lightweight React dashboard exposing:

| Feature              | Implementation note                                   |
|----------------------|-------------------------------------------------------|
| Job list with status | Filter by `new`, `queued`, `approved`, `applied`      |
| CV diff view         | Side-by-side JSON diff using `react-diff-viewer-continued` |
| Keyword match score  | TF-IDF against JD (local, no extra API calls)         |
| Approve / Reject / Edit | Approve pushes job_id to apply queue; Reject updates DB status |
| Status tracker       | `pending → applied → interview / rejection / ghosted` |

**Scoring note:** Start with a simple keyword overlap score (intersection of JD tokens vs CV tokens). Do not use Claude for scoring — it's an unnecessary API call when TF-IDF at this scale is both faster and free.

---

### 4. Apply Engine

**Three application modes:**

| Mode          | Trigger                          | Implementation          | Risk     |
|---------------|----------------------------------|-------------------------|----------|
| Easy Apply    | LinkedIn / StepStone detect      | Playwright form fill    | High     |
| Email Apply   | `apply@` / `jobs@` in listing    | Nodemailer + PDF attach | Low      |
| External Link | Company ATS redirect             | Flag → manual queue     | None     |

**Stealth configuration:**

```ts
import { chromium } from 'playwright-extra';
// Use playwright-extra's own stealth plugin, NOT puppeteer-extra-plugin-stealth
// puppeteer-extra-plugin-stealth has known compatibility gaps with playwright-extra
import StealthPlugin from 'playwright-extra-plugin-stealth';

chromium.use(StealthPlugin());

const browser = await chromium.launch({ headless: false }); // headed on VPS via Xvfb
```

**Human-like timing (required, not optional):**

```ts
const delay = (min: number, max: number) =>
  new Promise(r => setTimeout(r, min + Math.random() * (max - min)));

// Between form field fills: 400–1200ms
// Between page navigations: 1500–3500ms
// Between application submissions: 8–20 minutes
```

**Rate limits per platform (conservative starting point):**

| Platform   | Max applies/day | Inter-submit delay |
|------------|-----------------|-------------------|
| LinkedIn   | 10              | 12–20 min          |
| StepStone  | 15              | 8–15 min           |
| Email      | 30              | 3–8 min            |

These are conservative. Adjust based on observed block rates — do not raise them speculatively.

---

### 5. Database Schema (SQLite)

> **Concurrency note:** SQLite serializes writes. If scrapers run in parallel, use `WAL mode` (`PRAGMA journal_mode=WAL`) to allow concurrent reads alongside a single writer. For the volume this system targets (<1000 jobs/day), SQLite in WAL mode is sufficient. Document this explicitly so no developer "upgrades" to Postgres prematurely.

```sql
PRAGMA journal_mode=WAL;
PRAGMA foreign_keys=ON;

-- ─── JOBS ──────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS jobs (
  id           TEXT    NOT NULL PRIMARY KEY,      -- UUID v4, generated on insert
  platform     TEXT    NOT NULL,
  platform_id  TEXT    NOT NULL,                  -- native ID from source platform
  title        TEXT    NOT NULL,
  company      TEXT    NOT NULL,
  location     TEXT    NOT NULL,
  remote       INTEGER NOT NULL DEFAULT 0         -- 0=onsite, 1=hybrid, 2=remote
                       CHECK(remote IN (0, 1, 2)),
  description  TEXT    NOT NULL,
  url          TEXT    NOT NULL,
  apply_method TEXT    NOT NULL
                       CHECK(apply_method IN ('easy_apply', 'email', 'external')),
  posted_at    TEXT,                              -- ISO8601
  scraped_at   TEXT    NOT NULL DEFAULT (datetime('now')),
  status       TEXT    NOT NULL DEFAULT 'new'
                       CHECK(status IN ('new', 'queued', 'approved',
                                        'applied', 'rejected', 'stale'))
);

CREATE UNIQUE INDEX IF NOT EXISTS ux_jobs_platform_url
  ON jobs(platform, url);

CREATE INDEX IF NOT EXISTS ix_jobs_status
  ON jobs(status);

CREATE INDEX IF NOT EXISTS ix_jobs_scraped_at
  ON jobs(scraped_at DESC);

-- ─── CV VERSIONS ───────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS cv_versions (
  id           TEXT    NOT NULL PRIMARY KEY,      -- UUID v4
  job_id       TEXT    NOT NULL REFERENCES jobs(id) ON DELETE CASCADE,
  cv_json      TEXT    NOT NULL,                  -- full tailored CV as JSON string
  pdf_path     TEXT,                              -- absolute path on VPS
  match_score  REAL,                              -- TF-IDF keyword match 0.0–1.0
  created_at   TEXT    NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS ix_cv_versions_job_id
  ON cv_versions(job_id);

-- ─── APPLICATIONS ──────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS applications (
  id           INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
  job_id       TEXT    NOT NULL REFERENCES jobs(id) ON DELETE RESTRICT,
  cv_version_id TEXT   NOT NULL REFERENCES cv_versions(id),
  applied_at   TEXT    NOT NULL DEFAULT (datetime('now')),
  method       TEXT    NOT NULL
                       CHECK(method IN ('easy_apply', 'email', 'manual')),
  response     TEXT             CHECK(response IN (
                                  NULL, 'interview', 'rejection', 'ghosted'
                                )),
  response_at  TEXT,
  notes        TEXT
);

-- ─── LOGS ──────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS logs (
  id           INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
  level        TEXT    NOT NULL CHECK(level IN ('info', 'warn', 'error')),
  module       TEXT    NOT NULL,                  -- 'scraper' | 'tailor' | 'apply'
  message      TEXT    NOT NULL,
  context      TEXT,                              -- JSON blob for structured context
  created_at   TEXT    NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS ix_logs_level_module
  ON logs(level, module, created_at DESC);

-- ─── SETTINGS ──────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS settings (
  key          TEXT    NOT NULL PRIMARY KEY,
  value        TEXT    NOT NULL,
  updated_at   TEXT    NOT NULL DEFAULT (datetime('now'))
);
-- Stores runtime-configurable values: daily_apply_limit, active_platforms, etc.
```

---

### 6. Environment & Configuration

All secrets and runtime config must be validated at startup — not at first use.

```ts
// src/config.ts
import { z } from 'zod';

const EnvSchema = z.object({
  ANTHROPIC_API_KEY:   z.string().min(1),
  TELEGRAM_BOT_TOKEN:  z.string().min(1),
  TELEGRAM_CHAT_ID:    z.string().min(1),
  DATABASE_PATH:       z.string().default('./data/jobs.db'),
  PDF_OUTPUT_DIR:      z.string().default('./data/cvs'),
  NODE_ENV:            z.enum(['development', 'production']).default('development'),
  LOG_LEVEL:           z.enum(['info', 'warn', 'error']).default('info'),
});

export const config = EnvSchema.parse(process.env);
// Throws at startup if any required variable is missing — not silently at runtime
```

---

## Error Handling Strategy

Every module follows this contract:

| Failure Type             | Strategy                                        |
|--------------------------|-------------------------------------------------|
| Scraper DOM change       | Log `error` + alert Telegram + skip listing     |
| CAPTCHA detected         | Pause scraper 4h + alert Telegram + add to queue |
| Claude API 5xx           | Exponential backoff: 2s, 4s, 8s (max 3 retries) |
| Claude malformed output  | Zod validation → retry up to 2× → discard job   |
| Apply form changed       | Log `error` + flag job as `external` + alert    |
| DB write conflict (WAL)  | `better-sqlite3` is synchronous; retries not needed in single-process setup |

No silent failures. Every error writes to the `logs` table and sends a Telegram notification if severity is `error`.

---

## Risk Analysis

### Legal & Ethical

| Risk                          | Severity | Mitigation                                                 |
|-------------------------------|----------|------------------------------------------------------------|
| Violating platform ToS        | High     | Stay well below human-plausible apply rates; review gate   |
| Submitting inaccurate CV info | Critical | Claude only reorders — Zod schema enforces no field removal |
| Being flagged as bot          | Medium   | playwright-extra stealth, human-like delays, VPS IP        |
| Damaging employer relationships | Medium | Review gate is mandatory; no auto-apply ever              |
| GDPR — data at rest           | Medium   | All data local on VPS; no third-party data processors except Anthropic (review DPA) |
| GDPR — data minimization      | Low      | Purge stale listings after 90 days via scheduled job       |

### Technical

| Risk                     | Likelihood | Mitigation                                               |
|--------------------------|------------|----------------------------------------------------------|
| Site layout changes      | High       | Semantic selectors over XPath; selector config in DB `settings` |
| CAPTCHA blocks           | Medium     | 2captcha as fallback; manual queue flag                  |
| Claude API rate limits   | Low        | Bull queue with rate limiter; prompt caching reduces call count |
| Claude output malformed  | Low-Medium | Zod validation + retry logic (documented above)         |
| PDF formatting drift     | Medium     | Lock HTML template; snapshot test the PDF output        |
| SQLite write contention  | Low        | WAL mode; single-writer architecture documented          |

---

## Implementation Roadmap

### Phase 0 — Project Setup (Day 1–2)
- [ ] Initialize monorepo: `apps/bot`, `apps/dashboard`, `packages/cv-engine`, `packages/db`
- [ ] TypeScript strict mode, ESLint, Prettier configured in root
- [ ] `.env.example` committed; `config.ts` with Zod env validation
- [ ] SQLite schema migration script (`packages/db/migrations/001_initial.sql`)
- [ ] Validate DB schema with `better-sqlite3` integration tests

### Phase 1 — CV Engine (Week 1)
- [ ] Define `CVSchema` with Zod
- [ ] Implement `tailorCV()` with Claude API + prompt caching + retry logic
- [ ] Implement PDF renderer with Playwright `page.pdf()`
- [ ] Unit test: 5 real JDs → validate output schema, no hallucinations
- [ ] Lock and version-control the HTML CV template

### Phase 2 — Scrapers (Week 2)
- [ ] Arbeitsagentur API scraper (no anti-bot risk; use to calibrate DB schema)
- [ ] Indeed.de scraper (Cheerio; straightforward)
- [ ] StepStone.de scraper (Playwright; add stealth from start)
- [ ] Deduplication test: run scraper twice; assert zero duplicate inserts
- [ ] Telegram notification on scraper errors

### Phase 3 — Review Dashboard (Week 3)
- [ ] React dashboard: job list with status filter
- [ ] CV diff view (side-by-side JSON diff)
- [ ] TF-IDF keyword match score
- [ ] Approve → insert to apply queue / Reject → update DB status
- [ ] Status lifecycle tracking

> **Do not build Phase 4 until Phase 3 is stable.** The review gate must be proven reliable before automation submits real applications.

### Phase 4 — Apply Engine (Week 4–5)
- [ ] Email apply module (Nodemailer + PDF attach) — start here; lowest risk
- [ ] StepStone Easy Apply (Playwright)
- [ ] LinkedIn Easy Apply (Playwright) — implement last; highest bot detection risk
- [ ] Apply rate limiter enforced at queue level
- [ ] End-to-end test on staging accounts before production use

### Phase 5 — Production (Week 6–7)
- [ ] Deploy on Hetzner CX21 (Ubuntu 22.04 + Node.js 20 + PM2 + Xvfb)
- [ ] Daily cron: 06:00 scrape → queue → Telegram summary
- [ ] PM2 process config with restart policy and log rotation
- [ ] 90-day stale job purge job
- [ ] Cost monitoring: log Claude API token usage per run to `logs` table

---

## Tech Stack

```
Language:      TypeScript (strict mode)
Runtime:       Node.js 20+
Scraping:      Playwright + playwright-extra (stealth) + Cheerio
AI:            Anthropic Claude API (claude-sonnet-4-6) with prompt caching
PDF:           Playwright page.pdf() — no separate Puppeteer dependency
Validation:    Zod (CV schema, env schema, API responses)
Database:      SQLite via better-sqlite3 (WAL mode)
Queue:         BullMQ + ioredis
Dashboard:     React 19 + TailwindCSS
Email:         Nodemailer
Scheduler:     node-cron (triggers Bull jobs)
Deployment:    Hetzner VPS CX21 + PM2
Notifications: Telegram Bot API
```

**Dependencies deliberately excluded:**
- Puppeteer (Playwright covers all use cases including PDF)
- Prisma / Drizzle (better-sqlite3 with raw SQL is sufficient and faster at this scale)
- Redis Cloud (self-hosted ioredis on same VPS; avoid external dependency for a personal tool)

---

## Estimated Costs

| Service            | Cost                                                          |
|--------------------|---------------------------------------------------------------|
| Hetzner VPS CX21   | ~€4/month                                                     |
| Claude API (Sonnet)| ~€3–8/month (est. 200–400 tailored CVs with prompt caching)  |
| 2captcha (optional)| ~€2–5/month                                                   |
| **Total**          | **~€9–17/month**                                              |

Cost vs. original estimate: switching from Opus to Sonnet + enabling prompt caching reduces the Claude line item by ~50%.

---

## Recommended First Step

Build and validate the **CV Tailor module in isolation** before touching scrapers or browsers. It is the highest-value component, has no infrastructure dependencies, and you will learn immediately whether the prompt strategy holds up against real job descriptions.

```bash
mkdir -p packages/cv-engine/src
cd packages/cv-engine
pnpm init
pnpm add -D typescript @types/node
pnpm add @anthropic-ai/sdk zod
```

Test with 5 real German tech job descriptions manually. Validate that:
1. Output JSON passes `CVSchema.parse()`
2. No experience is fabricated
3. Summary rewrite quality is acceptable

Only after this passes human review on 10+ JDs should you build the scraper layer.

---

## Open Questions (Resolve Before Phase 2)

1. **CV language:** Is this targeting English-only, German-only, or bilingual applications? German Lebenslauf format has different conventions — this affects both the JSON schema and the HTML template.

2. **Expected daily volume:** How many listings/day is the target? This determines whether SQLite WAL is sufficient long-term or whether a migration path to Postgres is needed.

3. **`cv_versions` cardinality:** One tailored CV per application (current design), or a small set of named master variants (e.g., "backend-focused", "fullstack-focused") reused across similar roles?

4. **LinkedIn account age:** Is the LinkedIn account used for automation an established account (2+ years, connections, activity)? Fresh accounts running Easy Apply automation are flagged within hours.

---

*This document is a living specification. Update status, decisions, and open questions as the build progresses. Version and date the header on each significant revision.*
