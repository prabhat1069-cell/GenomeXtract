import React, { useEffect, useState } from 'react';
import { X, Copy, Check, FolderOpen } from 'lucide-react';
import { formatBytes } from '../../utils/format';

interface SequencePreviewModalProps {
  filePath: string | null;
  title?: string;
  onClose: () => void;
}

export const SequencePreviewModal: React.FC<SequencePreviewModalProps> = ({
  filePath,
  title,
  onClose,
}) => {
  const [content, setContent] = useState('');
  const [truncated, setTruncated] = useState(false);
  const [totalBytes, setTotalBytes] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!filePath) return;
    setError(null);
    window.genomeXtract
      .readFilePreview(filePath, 131072)
      .then((res) => {
        setContent(res.content);
        setTruncated(res.truncated);
        setTotalBytes(res.totalBytes);
      })
      .catch((err) => {
        setError(err instanceof Error ? err.message : String(err));
      });
  }, [filePath]);

  useEffect(() => {
    if (!filePath) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [filePath, onClose]);

  if (!filePath) return null;

  return (
    <div
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-6"
    >
      <div className="flex max-h-[85vh] w-full max-w-4xl flex-col overflow-hidden rounded-xl border border-slate-200 bg-white shadow-2xl">
        <div className="flex items-center justify-between gap-4 border-b border-slate-200 bg-slate-50 px-5 py-3.5">
          <div className="min-w-0 flex-1">
            <h3 className="truncate text-sm font-semibold text-slate-900">
              {title || 'Sequence & Report Preview'}
            </h3>
            <p
              title={filePath}
              className="mt-0.5 truncate font-mono text-xs text-slate-500"
            >
              {filePath} ({formatBytes(totalBytes)})
            </p>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            <button
              type="button"
              onClick={() => {
                navigator.clipboard.writeText(content);
                setCopied(true);
                setTimeout(() => setCopied(false), 1500);
              }}
              className="btn-secondary px-3 py-1.5 text-xs"
            >
              {copied ? <Check className="h-3.5 w-3.5 text-forest-700" /> : <Copy className="h-3.5 w-3.5" />}
              {copied ? 'Copied' : 'Copy'}
            </button>
            <button
              type="button"
              onClick={() => void window.genomeXtract.openPathInExplorer(filePath)}
              className="btn-secondary px-3 py-1.5 text-xs"
            >
              <FolderOpen className="h-3.5 w-3.5" />
              Show in Explorer
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close preview"
              title="Close (Esc)"
              className="btn-secondary px-3 py-1.5 text-xs text-slate-700 hover:bg-slate-200 hover:text-slate-900"
            >
              <X className="h-3.5 w-3.5" />
              Close
            </button>
          </div>
        </div>
        <div className="flex-1 overflow-auto bg-slate-950 p-4 font-mono text-xs leading-relaxed text-emerald-300">
          {error ? (
            <div className="text-rose-400">{error}</div>
          ) : (
            <pre className="whitespace-pre-wrap break-all">{content || '(Empty file)'}</pre>
          )}
        </div>
        {truncated && (
          <div className="border-t border-slate-200 bg-amber-50 px-5 py-2 text-xs text-amber-800">
            Preview truncated to first 128 KB of {formatBytes(totalBytes)}. Open the file locally for complete contents.
          </div>
        )}
      </div>
    </div>
  );
};

