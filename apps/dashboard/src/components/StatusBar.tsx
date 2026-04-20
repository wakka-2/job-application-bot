import type { StatusCounts } from '../types.js';

interface Props {
  counts: StatusCounts | null;
}

const BADGES = [
  { key: 'new', label: 'New', color: 'bg-blue-600' },
  { key: 'queued', label: 'Awaiting Review', color: 'bg-yellow-600' },
  { key: 'approved', label: 'Approved', color: 'bg-green-600' },
  { key: 'applied', label: 'Applied', color: 'bg-purple-600' },
  { key: 'rejected', label: 'Rejected', color: 'bg-red-800' },
] as const;

export function StatusBar({ counts }: Props) {
  return (
    <div className="flex flex-wrap gap-3 mb-6">
      {BADGES.map(({ key, label, color }) => (
        <div key={key} className={`flex items-center gap-2 px-3 py-1.5 rounded-lg ${color} bg-opacity-20 border border-current border-opacity-30`}>
          <span className={`text-xs font-medium text-gray-300`}>{label}</span>
          <span className="text-sm font-bold text-white">{counts?.[key] ?? '—'}</span>
        </div>
      ))}
    </div>
  );
}
