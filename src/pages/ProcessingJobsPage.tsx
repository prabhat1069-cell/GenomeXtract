import React, { useState } from 'react';
import { Activity, XCircle, FileText, Loader2 } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { EmptyState } from '../components/common/EmptyState';
import { formatDateTime } from '../utils/format';

export const ProcessingJobsPage: React.FC = () => {
  const { jobs, pushNotification } = useApp();
  const [logModalContent, setLogModalContent] = useState<{ jobId: string; text: string } | null>(null);

  if (jobs.length === 0) {
    return (
      <EmptyState
        icon={Activity}
        title="No Processing Jobs Recorded"
        description="Background R/Bioconductor validation, chromosome splitting, indexing, GFF3 parsing, extraction, and backup jobs will appear here with real-time progress and logs."
      />
    );
  }

  const handleCancel = async (jobId: string) => {
    const ok = await window.genomeXtract.cancelJob(jobId);
    pushNotification(
      ok ? 'info' : 'warning',
      'Job Cancellation',
      ok ? `Cancellation signal sent to ${jobId}.` : 'Job is no longer running.'
    );
  };

  const handleViewLog = async (jobId: string) => {
    const text = await window.genomeXtract.readJobLog(jobId);
    setLogModalContent({ jobId, text: text || '(No log lines recorded for this job)' });
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-bold text-slate-900">Background Processing Jobs</h1>
        <p className="mt-0.5 text-sm text-slate-600">
          Real-time subprocess progress, status history, cancellation controls, and R execution logs.
        </p>
      </div>

      <div className="card overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
              <tr>
                <th className="px-4 py-3">Job ID</th>
                <th className="px-4 py-3">Type</th>
                <th className="px-4 py-3">Project</th>
                <th className="px-4 py-3">Status & Progress</th>
                <th className="px-4 py-3">Message</th>
                <th className="px-4 py-3">Started</th>
                <th className="px-4 py-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {jobs.map((j) => (
                <tr key={j.id} className="hover:bg-slate-50">
                  <td className="px-4 py-2.5 font-mono text-[11px] text-slate-600">{j.id}</td>
                  <td className="px-4 py-2.5 font-medium capitalize text-slate-900">
                    {j.jobType.replace(/_/g, ' ')}
                  </td>
                  <td className="px-4 py-2.5 text-slate-600">{j.projectName || 'System'}</td>
                  <td className="px-4 py-2.5 min-w-[160px]">
                    <div className="flex items-center gap-2">
                      <span
                        className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                          j.status === 'completed'
                            ? 'bg-forest-50 text-forest-800'
                            : j.status === 'failed'
                            ? 'bg-rose-50 text-rose-700'
                            : j.status === 'cancelled'
                            ? 'bg-slate-200 text-slate-700'
                            : 'bg-amber-50 text-amber-800'
                        }`}
                      >
                        {j.status === 'running' && <Loader2 className="h-3 w-3 animate-spin" />}
                        {j.status}
                      </span>
                      <span className="font-mono text-[11px] text-slate-500">
                        {Math.round(j.progress)}%
                      </span>
                    </div>
                    <div className="mt-1 h-1.5 w-full overflow-hidden rounded-full bg-slate-200">
                      <div
                        className={`h-full transition-all ${
                          j.status === 'failed' ? 'bg-rose-500' : 'bg-forest-600'
                        }`}
                        style={{ width: `${Math.min(100, Math.max(0, j.progress))}%` }}
                      />
                    </div>
                  </td>
                  <td className="max-w-xs truncate px-4 py-2.5 text-slate-600" title={j.errorDetails || j.progressMessage || ''}>
                    {j.errorDetails ? (
                      <span className="text-rose-700">{j.errorDetails}</span>
                    ) : (
                      j.progressMessage || '—'
                    )}
                  </td>
                  <td className="px-4 py-2.5 text-slate-500">{formatDateTime(j.startTime)}</td>
                  <td className="px-4 py-2.5 text-right">
                    <div className="inline-flex gap-1.5">
                      <button
                        onClick={() => void handleViewLog(j.id)}
                        className="btn-secondary px-2 py-1 text-[11px]"
                      >
                        <FileText className="h-3 w-3" /> Log
                      </button>
                      {(j.status === 'running' || j.status === 'pending') && (
                        <button
                          onClick={() => void handleCancel(j.id)}
                          className="rounded-lg border border-rose-200 bg-rose-50 px-2 py-1 text-[11px] text-rose-700 hover:bg-rose-100"
                        >
                          <XCircle className="h-3 w-3 inline mr-1" /> Cancel
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {logModalContent && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-6">
          <div className="flex max-h-[80vh] w-full max-w-3xl flex-col overflow-hidden rounded-xl border border-slate-200 bg-white shadow-2xl">
            <div className="flex items-center justify-between border-b border-slate-200 bg-slate-50 px-5 py-3">
              <h3 className="font-mono text-xs font-semibold text-slate-800">
                Job Log: {logModalContent.jobId}
              </h3>
              <button
                onClick={() => setLogModalContent(null)}
                className="btn-secondary px-3 py-1 text-xs"
              >
                Close
              </button>
            </div>
            <pre className="flex-1 overflow-auto bg-slate-950 p-4 font-mono text-xs text-slate-200 whitespace-pre-wrap">
              {logModalContent.text}
            </pre>
          </div>
        </div>
      )}
    </div>
  );
};

