// ─── Enums ────────────────────────────────────────────────────────────────────

export type Platform = 'stepstone' | 'indeed' | 'linkedin' | 'arbeitsagentur' | 'xing';

export type ApplyMethod = 'easy_apply' | 'email' | 'external';

export type RemoteType = 0 | 1 | 2; // 0=onsite, 1=hybrid, 2=remote

export type JobStatus = 'new' | 'queued' | 'approved' | 'applied' | 'rejected' | 'stale';

export type ApplicationResponse = 'interview' | 'rejection' | 'ghosted';

export type ApplicationMethod = 'easy_apply' | 'email' | 'manual';

export type LogLevel = 'info' | 'warn' | 'error';

export type LogModule = 'scraper' | 'tailor' | 'apply' | 'telegram' | 'cron' | 'db';

// ─── Database row types ───────────────────────────────────────────────────────

export interface Job {
  id: string;
  platform: Platform;
  platform_id: string;
  title: string;
  company: string;
  location: string;
  remote: RemoteType;
  description: string;
  url: string;
  apply_method: ApplyMethod;
  posted_at: string | null;
  scraped_at: string;
  status: JobStatus;
}

export interface CvVersion {
  id: string;
  job_id: string;
  cv_json: string;
  pdf_path: string | null;
  match_score: number | null;
  created_at: string;
}

export interface Application {
  id: number;
  job_id: string;
  cv_version_id: string;
  applied_at: string;
  method: ApplicationMethod;
  response: ApplicationResponse | null;
  response_at: string | null;
  notes: string | null;
}

export interface Log {
  id: number;
  level: LogLevel;
  module: LogModule;
  message: string;
  context: string | null;
  created_at: string;
}

// ─── Scraper output ───────────────────────────────────────────────────────────

export interface ScrapedJob {
  platform: Platform;
  platform_id: string;
  title: string;
  company: string;
  location: string;
  remote: RemoteType;
  description: string;
  url: string;
  apply_method: ApplyMethod;
  posted_at: string | null;
}

// ─── Queue payloads ───────────────────────────────────────────────────────────

export interface TailorJobPayload {
  job_id: string;
}

export interface ApplyJobPayload {
  job_id: string;
  cv_version_id: string;
}

export interface LinkedInApplyPayload {
  job_id: string;
  cv_version_id: string;
  linkedin_url: string;
}
