export interface Job {
  id: string;
  platform: string;
  title: string;
  company: string;
  location: string;
  remote: 0 | 1 | 2;
  url: string;
  apply_method: string;
  scraped_at: string;
  status: string;
}

export interface CvVersion {
  id: string;
  job_id: string;
  cv_json: string;
  pdf_path: string | null;
  match_score: number | null;
  created_at: string;
}

export interface StatusCounts {
  new: number;
  queued: number;
  approved: number;
  applied: number;
  rejected: number;
  stale: number;
}
