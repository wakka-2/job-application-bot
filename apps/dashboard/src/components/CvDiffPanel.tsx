import ReactDiffViewer, { DiffMethod } from 'react-diff-viewer-continued';
import type { CvVersion } from '../types.js';

interface Props {
  masterCvJson: string;
  cvVersion: CvVersion | null;
  loading: boolean;
}

function prettify(json: string): string {
  try {
    return JSON.stringify(JSON.parse(json), null, 2);
  } catch {
    return json;
  }
}

export function CvDiffPanel({ masterCvJson, cvVersion, loading }: Props) {
  if (loading) {
    return (
      <div className="flex items-center justify-center h-full text-gray-500 text-sm">
        Loading tailored CV...
      </div>
    );
  }

  if (!cvVersion) {
    return (
      <div className="flex items-center justify-center h-full text-gray-600 text-sm">
        Select a job to see the tailored CV diff
      </div>
    );
  }

  return (
    <div className="overflow-auto h-full text-xs">
      <div className="flex items-center justify-between px-4 py-2 bg-gray-800 border-b border-gray-700 sticky top-0">
        <span className="text-gray-400 text-xs">Master CV → Tailored CV</span>
        {cvVersion.pdf_path && (
          <a
            href={`/api/cv/${cvVersion.id}/pdf`}
            target="_blank"
            rel="noopener noreferrer"
            className="text-blue-400 hover:text-blue-300 text-xs"
          >
            ↓ Download PDF
          </a>
        )}
      </div>
      <ReactDiffViewer
        oldValue={prettify(masterCvJson)}
        newValue={prettify(cvVersion.cv_json)}
        splitView={true}
        compareMethod={DiffMethod.WORDS}
        useDarkTheme={true}
        leftTitle="Master CV"
        rightTitle="Tailored CV"
        styles={{
          variables: {
            dark: {
              diffViewerBackground: '#111827',
              addedBackground: '#052e16',
              addedColor: '#86efac',
              removedBackground: '#450a0a',
              removedColor: '#fca5a5',
            },
          },
        }}
      />
    </div>
  );
}
