import { useState, useEffect, useCallback } from 'react';
import type { Job, CvVersion, StatusCounts } from '../types.js';

export function useJobs(statusFilter: string) {
  const [jobs, setJobs] = useState<Job[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const fetchJobs = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`/api/jobs?status=${statusFilter}`);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = (await res.json()) as Job[];
      setJobs(data);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to load jobs');
    } finally {
      setLoading(false);
    }
  }, [statusFilter]);

  useEffect(() => {
    void fetchJobs();
  }, [fetchJobs]);

  return { jobs, loading, error, refetch: fetchJobs };
}

export function useJobCv(jobId: string | null) {
  const [cv, setCv] = useState<CvVersion | null>(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!jobId) { setCv(null); return; }
    setLoading(true);
    fetch(`/api/jobs/${jobId}/cv`)
      .then((r) => r.json() as Promise<CvVersion>)
      .then(setCv)
      .catch(() => setCv(null))
      .finally(() => setLoading(false));
  }, [jobId]);

  return { cv, loading };
}

export function useStatusCounts() {
  const [counts, setCounts] = useState<StatusCounts | null>(null);

  useEffect(() => {
    const load = () => {
      fetch('/api/stats')
        .then((r) => r.json() as Promise<StatusCounts>)
        .then(setCounts)
        .catch(() => {});
    };
    load();
    const interval = setInterval(load, 30_000);
    return () => clearInterval(interval);
  }, []);

  return counts;
}
