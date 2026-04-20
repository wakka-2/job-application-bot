import type { Job } from '../types.js';

interface Props {
  job: Job;
  matchScore: number | null;
  isSelected: boolean;
  onSelect: () => void;
  onApprove: () => void;
  onReject: () => void;
}

const REMOTE_LABELS = { 0: '🏢 Onsite', 1: '🔀 Hybrid', 2: '🏠 Remote' } as const;

function ScorePill({ score }: { score: number | null }) {
  if (score === null) return null;
  const pct = Math.round(score * 100);
  const color = pct >= 70 ? 'text-green-400' : pct >= 50 ? 'text-yellow-400' : 'text-red-400';
  return <span className={`text-xs font-semibold ${color}`}>{pct}% match</span>;
}

export function JobCard({ job, matchScore, isSelected, onSelect, onApprove, onReject }: Props) {
  return (
    <div
      className={`rounded-xl border p-4 cursor-pointer transition-colors ${
        isSelected
          ? 'border-blue-500 bg-gray-800'
          : 'border-gray-700 bg-gray-900 hover:border-gray-500'
      }`}
      onClick={onSelect}
    >
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <h3 className="font-semibold text-white truncate">{job.title}</h3>
          <p className="text-sm text-gray-400 truncate">{job.company} · {job.location}</p>
          <div className="flex items-center gap-3 mt-1">
            <span className="text-xs text-gray-500">{REMOTE_LABELS[job.remote]}</span>
            <span className="text-xs text-gray-600">{job.platform}</span>
            <ScorePill score={matchScore} />
          </div>
        </div>
        {job.status === 'queued' && (
          <div className="flex gap-1 shrink-0" onClick={(e) => e.stopPropagation()}>
            <button
              onClick={onApprove}
              className="px-2.5 py-1 text-xs font-medium bg-green-700 hover:bg-green-600 text-white rounded-md transition-colors"
            >
              ✓ Approve
            </button>
            <button
              onClick={onReject}
              className="px-2.5 py-1 text-xs font-medium bg-gray-700 hover:bg-red-800 text-white rounded-md transition-colors"
            >
              ✕
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
