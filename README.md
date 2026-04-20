# Job Application Bot — Germany

Automated job application system for the German market. Scrapes listings, tailors your CV per role using Claude AI, and lets you review + approve via Telegram before anything is submitted.

## Architecture

```
apps/
  bot/          Node.js orchestrator — scrapers, Claude pipeline, Telegram bot, cron
  dashboard/    React + Vite review UI — job list, CV diff, approve/reject

packages/
  cv-engine/    Claude API tailoring + Zod schema validation + Playwright PDF renderer
  db/           SQLite (better-sqlite3) — migrations, typed query repositories
  shared/       Config (Zod env validation), types, logger
```

## Quick Start

### Prerequisites
- Node.js 20+
- pnpm 10+

### 1. Clone and install
```bash
git clone https://github.com/wakka-2/job-application-bot
cd job-application-bot
pnpm install
```

### 2. Configure environment
```bash
cp .env.example .env
# Fill in: ANTHROPIC_API_KEY, TELEGRAM_BOT_TOKEN, TELEGRAM_CHAT_ID
```

### 3. Add your CV
```bash
cp cv.example.json cv.json
# Edit cv.json with your real details
```

### 4. Build all packages
```bash
pnpm build
```

### 5. Run locally
```bash
cd apps/bot
pnpm start
```

Dashboard (separate terminal):
```bash
cd apps/dashboard
pnpm dev
# Open http://localhost:3000
```

## How It Works

1. **Daily scrape** (06:00 Berlin time): Arbeitsagentur, Indeed.de, StepStone are scraped for new listings
2. **CV tailoring**: Each new listing is sent to Claude (`claude-sonnet-4-6`) which rewrites your CV to mirror the role's language — never fabricating, only reordering and emphasising
3. **TF-IDF scoring**: A local keyword match score (0–100%) is calculated without any API call
4. **Telegram review**: You receive a message per job with Approve / Reject buttons
5. **Apply**:
   - Email + StepStone: bot handles automatically
   - LinkedIn: bot pre-fills the Easy Apply form, you click Submit

## Telegram Commands

| Command | Action |
|---------|--------|
| `/status` | Current stats — scraped, queued, applied |
| `/pending` | Show jobs waiting for your review |
| `/submitted_<id>` | Mark LinkedIn job as submitted |
| `/skip_<id>` | Skip a LinkedIn job |

## Production Deployment (Hetzner VPS)

```bash
pnpm build
pm2 start ecosystem.config.cjs
pm2 save
pm2 startup
```

## Tech Stack

| Layer | Choice | Reason |
|-------|--------|--------|
| Language | TypeScript strict | Type safety end-to-end |
| AI | Claude Sonnet 4.6 + prompt caching | Cost-efficient, high-quality JSON rewriting |
| Scraping | Playwright + Cheerio | Headed browser for JS-heavy sites, fast HTML for static |
| Database | SQLite WAL mode | Zero-infrastructure, sufficient for <1k jobs/day |
| PDF | Playwright `page.pdf()` | No extra Puppeteer dependency |
| Validation | Zod throughout | CV schema, env config, Claude output |
| Notifications | Telegram Bot API | Review from phone, anywhere |

## Cost Estimate

| Service | Monthly |
|---------|---------|
| Hetzner CX21 VPS | ~€4 |
| Claude API (Sonnet + caching) | ~€3–8 |
| 2captcha (optional) | ~€2–5 |
| **Total** | **~€9–17** |
