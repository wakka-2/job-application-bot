import { createServer, type IncomingMessage, type ServerResponse } from 'http';
import { createReadStream, existsSync } from 'fs';
import { createLogger } from '@job-bot/shared';
import type { Repositories } from '@job-bot/db';

const logger = createLogger('telegram'); // reuse telegram module bucket

const PORT = 3001;

// ─── Minimal routing helpers ──────────────────────────────────────────────────

function json(res: ServerResponse, status: number, data: unknown): void {
  const body = JSON.stringify(data);
  res.writeHead(status, {
    'Content-Type': 'application/json',
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET, PATCH, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
  });
  res.end(body);
}

function readBody(req: IncomingMessage): Promise<string> {
  return new Promise((resolve, reject) => {
    let body = '';
    req.on('data', (chunk) => { body += String(chunk); });
    req.on('end', () => resolve(body));
    req.on('error', reject);
  });
}

function matchPath(pathname: string, pattern: RegExp): RegExpMatchArray | null {
  return pathname.match(pattern);
}

// ─── Route handlers ───────────────────────────────────────────────────────────

function handleGetJobs(req: IncomingMessage, res: ServerResponse, repos: Repositories): void {
  const url = new URL(req.url ?? '/', `http://localhost:${PORT}`);
  const status = url.searchParams.get('status') ?? 'queued';

  const validStatuses = ['new', 'queued', 'approved', 'applied', 'rejected', 'stale', 'all'];
  if (!validStatuses.includes(status)) {
    json(res, 400, { error: 'Invalid status filter' });
    return;
  }

  const jobs =
    status === 'all'
      ? [
          ...repos.jobs.findByStatus('new'),
          ...repos.jobs.findByStatus('queued'),
          ...repos.jobs.findByStatus('approved'),
          ...repos.jobs.findByStatus('applied'),
          ...repos.jobs.findByStatus('rejected'),
        ]
      : repos.jobs.findByStatus(status as Parameters<typeof repos.jobs.findByStatus>[0]);

  json(res, 200, jobs);
}

function handleGetJobCv(
  res: ServerResponse,
  repos: Repositories,
  jobId: string,
): void {
  const cv = repos.cvVersions.latestForJob(jobId);
  if (!cv) {
    json(res, 404, { error: 'No CV version found for this job' });
    return;
  }
  json(res, 200, cv);
}

async function handlePatchJobStatus(
  req: IncomingMessage,
  res: ServerResponse,
  repos: Repositories,
  jobId: string,
): Promise<void> {
  const body = await readBody(req);
  let parsed: { status?: string };
  try {
    parsed = JSON.parse(body) as { status?: string };
  } catch {
    json(res, 400, { error: 'Invalid JSON body' });
    return;
  }

  const valid = ['queued', 'approved', 'applied', 'rejected', 'stale'];
  if (!parsed.status || !valid.includes(parsed.status)) {
    json(res, 400, { error: `status must be one of: ${valid.join(', ')}` });
    return;
  }

  const job = repos.jobs.findById(jobId);
  if (!job) {
    json(res, 404, { error: 'Job not found' });
    return;
  }

  repos.jobs.updateStatus(jobId, parsed.status as Parameters<typeof repos.jobs.updateStatus>[1]);
  json(res, 200, { ok: true });
}

function handleGetStats(res: ServerResponse, repos: Repositories): void {
  const counts = repos.jobs.countByStatus();
  const todayApps = repos.applications.countToday();
  const weekApps = repos.applications.countThisWeek();
  const recentLogs = repos.logs.findRecent(20);

  json(res, 200, {
    jobs: counts,
    applications: { today: todayApps, week: weekApps },
    recentErrors: recentLogs.filter((l) => l.level === 'error').slice(0, 5),
  });
}

function handleServePdf(res: ServerResponse, repos: Repositories, cvVersionId: string): void {
  const cv = repos.cvVersions.findById(cvVersionId);
  if (!cv?.pdf_path || !existsSync(cv.pdf_path)) {
    json(res, 404, { error: 'PDF not found' });
    return;
  }

  res.writeHead(200, {
    'Content-Type': 'application/pdf',
    'Content-Disposition': `attachment; filename="cv-${cvVersionId}.pdf"`,
    'Access-Control-Allow-Origin': '*',
  });
  createReadStream(cv.pdf_path).pipe(res);
}

// ─── Server factory ───────────────────────────────────────────────────────────

export function startApiServer(repos: Repositories): void {
  const server = createServer((req, res) => {
    const pathname = new URL(req.url ?? '/', `http://localhost:${PORT}`).pathname;
    const method = req.method?.toUpperCase() ?? 'GET';

    // CORS preflight
    if (method === 'OPTIONS') {
      res.writeHead(204, { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Methods': 'GET, PATCH, OPTIONS', 'Access-Control-Allow-Headers': 'Content-Type' });
      res.end();
      return;
    }

    // GET /api/jobs
    if (method === 'GET' && pathname === '/api/jobs') {
      handleGetJobs(req, res, repos);
      return;
    }

    // GET /api/jobs/:id/cv
    const cvMatch = matchPath(pathname, /^\/api\/jobs\/([^/]+)\/cv$/);
    if (method === 'GET' && cvMatch?.[1]) {
      handleGetJobCv(res, repos, cvMatch[1]);
      return;
    }

    // PATCH /api/jobs/:id/status
    const statusMatch = matchPath(pathname, /^\/api\/jobs\/([^/]+)\/status$/);
    if (method === 'PATCH' && statusMatch?.[1]) {
      void handlePatchJobStatus(req, res, repos, statusMatch[1]);
      return;
    }

    // GET /api/stats
    if (method === 'GET' && pathname === '/api/stats') {
      handleGetStats(res, repos);
      return;
    }

    // GET /api/cv/:id/pdf
    const pdfMatch = matchPath(pathname, /^\/api\/cv\/([^/]+)\/pdf$/);
    if (method === 'GET' && pdfMatch?.[1]) {
      handleServePdf(res, repos, pdfMatch[1]);
      return;
    }

    // GET /api/health
    if (method === 'GET' && pathname === '/api/health') {
      json(res, 200, { ok: true, ts: new Date().toISOString() });
      return;
    }

    json(res, 404, { error: 'Not found' });
  });

  server.listen(PORT, '127.0.0.1', () => {
    logger.info(`API server listening on http://127.0.0.1:${PORT}`);
  });

  server.on('error', (err) => {
    logger.error('API server error', { error: err.message });
  });
}
