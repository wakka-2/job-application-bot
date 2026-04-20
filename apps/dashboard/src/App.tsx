import { useState, useCallback } from 'react';
import { StatusBar } from './components/StatusBar.js';
import { JobCard } from './components/JobCard.js';
import { CvDiffPanel } from './components/CvDiffPanel.js';
import { useJobs, useJobCv, useStatusCounts } from './hooks/useJobs.js';
import type { Job } from './types.js';

const STATUS_FILTERS = ['queued', 'approved', 'applied', 'rejected', 'all'] as const;
type StatusFilter = (typeof STATUS_FILTERS)[number];

async function updateJobStatus(jobId: string, status: string): Promise<void> {
  await fetch(`/api/jobs/${jobId}/status`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ status }),
  });
}

export function App() {
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('queued');
  const [selectedJobId, setSelectedJobId] = useState<string | null>(null);
  const [masterCvJson, setMasterCvJson] = useState<string>('{}');

  const { jobs, loading, error, refetch } = useJobs(statusFilter);
  const { cv, loading: cvLoading } = useJobCv(selectedJobId);
  const counts = useStatusCounts();

  const selectedJob = jobs.find((j) => j.id === selectedJobId) ?? null;

  const handleApprove = useCallback(
    async (job: Job) => {
      await updateJobStatus(job.id, 'approved');
      await refetch();
      if (selectedJobId === job.id) setSelectedJobId(null);
    },
    [refetch, selectedJobId],
  );

  const handleReject = useCallback(
    async (job: Job) => {
      await updateJobStatus(job.id, 'rejected');
      await refetch();
      if (selectedJobId === job.id) setSelectedJobId(null);
    },
    [refetch, selectedJobId],
  );

  return (
    <div className="min-h-screen flex flex-col">
      {/* Header */}
      <header className="border-b border-gray-800 px-6 py-4 flex items-center justify-between">
        <h1 className="text-lg font-bold text-white">🤖 Job Bot</h1>
        <StatusBar counts={counts} />
      </header>

      <div className="flex flex-1 overflow-hidden">
        {/* Left pane — job list */}
        <div className="w-96 shrink-0 border-r border-gray-800 flex flex-col">
          {/* Filter tabs */}
          <div className="flex border-b border-gray-800 px-2 pt-2 gap-1">
            {STATUS_FILTERS.map((f) => (
              <button
                key={f}
                onClick={() => { setStatusFilter(f); setSelectedJobId(null); }}
                className={`px-3 py-1.5 text-xs rounded-t-md capitalize transition-colors ${
                  statusFilter === f
                    ? 'bg-gray-800 text-white border-b-2 border-blue-500'
                    : 'text-gray-500 hover:text-gray-300'
                }`}
              >
                {f}
              </button>
            ))}
          </div>

          {/* Job list */}
          <div className="flex-1 overflow-y-auto p-3 space-y-2">
            {loading && (
              <p className="text-center text-gray-600 text-sm pt-8">Loading...</p>
            )}
            {error && (
              <p className="text-center text-red-500 text-sm pt-8">{error}</p>
            )}
            {!loading && !error && jobs.length === 0 && (
              <p className="text-center text-gray-600 text-sm pt-8">No jobs in this status.</p>
            )}
            {jobs.map((job) => {
              const jobCvScore = job.id === selectedJobId ? cv?.match_score ?? null : null;
              return (
                <JobCard
                  key={job.id}
                  job={job}
                  matchScore={jobCvScore}
                  isSelected={job.id === selectedJobId}
                  onSelect={() => setSelectedJobId(job.id === selectedJobId ? null : job.id)}
                  onApprove={() => void handleApprove(job)}
                  onReject={() => void handleReject(job)}
                />
              );
            })}
          </div>
        </div>

        {/* Right pane — CV diff */}
        <div className="flex-1 overflow-hidden flex flex-col">
          {selectedJob ? (
            <>
              <div className="px-6 py-3 border-b border-gray-800 flex items-center justify-between">
                <div>
                  <h2 className="font-semibold text-white">{selectedJob.title}</h2>
                  <p className="text-sm text-gray-400">{selectedJob.company} · {selectedJob.location}</p>
                </div>
                <a
                  href={selectedJob.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-xs text-blue-400 hover:text-blue-300"
                >
                  Open listing ↗
                </a>
              </div>
              <div className="flex-1 overflow-hidden">
                <CvDiffPanel
                  masterCvJson={masterCvJson}
                  cvVersion={cv}
                  loading={cvLoading}
                />
              </div>
            </>
          ) : (
            <div className="flex-1 flex items-center justify-center text-gray-600 text-sm">
              Select a job from the list to review the tailored CV
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
