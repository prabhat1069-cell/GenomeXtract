import React, { useEffect, useState } from 'react';
import {
  CloudUpload,
  CheckCircle2,
  AlertTriangle,
  RefreshCw,
  Trash2,
  Download,
  ShieldOff,
  Loader2,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { formatBytes, formatDateTime } from '../utils/format';
import type { CloudBackupRecord, CloudConfig } from '../../shared/types';

export const CloudBackupPage: React.FC = () => {
  const { activeProject, refreshAll, pushNotification } = useApp();
  const [config, setConfig] = useState<CloudConfig | null>(null);
  const [secretKey, setSecretKey] = useState('');
  const [connStatus, setConnStatus] = useState<{ ok: boolean; message: string } | null>(null);
  const [history, setHistory] = useState<CloudBackupRecord[]>([]);
  const [busy, setBusy] = useState(false);

  // Separate checkable scopes; raw FASTA is explicit opt-in and OFF by default
  const [includeMetadata, setIncludeMetadata] = useState(true);
  const [includeAnnotations, setIncludeAnnotations] = useState(true);
  const [includeChromosomeFastas, setIncludeChromosomeFastas] = useState(false);
  const [includeExtractionResults, setIncludeExtractionResults] = useState(true);
  const [includeReports, setIncludeReports] = useState(true);
  const [includeRawFastaOptIn, setIncludeRawFastaOptIn] = useState(false);

  const loadCloud = async () => {
    const [cfg, hist] = await Promise.all([
      window.genomeXtract.getCloudConfig(),
      window.genomeXtract.listCloudBackups(activeProject?.id),
    ]);
    setConfig(cfg);
    setHistory(hist);
  };

  useEffect(() => {
    void loadCloud();
  }, [activeProject?.id]);

  if (!config) return null;

  const handleSaveConfig = async (e: React.FormEvent) => {
    e.preventDefault();
    const saved = await window.genomeXtract.saveCloudConfig({
      enabled: config.enabled,
      provider: config.provider,
      endpoint: config.endpoint,
      bucketOrPath: config.bucketOrPath,
      region: config.region,
      accessKey: config.accessKey,
      autoSyncMetadataOnly: config.autoSyncMetadataOnly,
      ...(secretKey ? { secretKey } : {}),
    });
    setConfig(saved);
    setSecretKey('');
    pushNotification('success', 'Cloud Settings Saved', 'Storage adapter configuration updated.');
  };

  const handleTest = async () => {
    setBusy(true);
    try {
      const res = await window.genomeXtract.testCloudConnection();
      setConnStatus(res);
      pushNotification(res.ok ? 'success' : 'error', 'Connection Test', res.message);
    } finally {
      setBusy(false);
    }
  };

  const handleBackup = async () => {
    if (!activeProject) {
      pushNotification('warning', 'No Active Project', 'Select a project before running backup.');
      return;
    }
    setBusy(true);
    try {
      const rec = await window.genomeXtract.runCloudBackup({
        projectId: activeProject.id,
        includeMetadata,
        includeAnnotations,
        includeChromosomeFastas,
        includeExtractionResults,
        includeReports,
        includeRawFastaOptIn,
      });
      await loadCloud();
      await refreshAll();
      pushNotification(
        rec.conflictDetected ? 'warning' : 'success',
        'Backup Completed',
        `Backed up ${rec.fileCount} file(s) (${formatBytes(rec.totalBytes)}).`
      );
    } catch (err) {
      await loadCloud();
      pushNotification('error', 'Backup Failed', err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const handleRestore = async (projectId: string) => {
    const dest = await window.genomeXtract.selectDirectory('Select Restore Destination Folder');
    if (!dest) return;
    setBusy(true);
    try {
      const res = await window.genomeXtract.restoreCloudBackup(projectId, dest);
      pushNotification('success', 'Restore Complete', `Restored ${res.restoredCount} file(s) to ${dest}.`);
    } catch (err) {
      pushNotification('error', 'Restore Failed', err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold text-slate-900">Optional Cloud Backup & Sync</h1>
          <p className="mt-0.5 text-sm text-slate-600">
            Core genomic processing runs 100% locally offline. Configure an independent storage adapter to back up selected metadata, annotations, and results.
          </p>
        </div>

        <button
          onClick={async () => {
            const cleared = await window.genomeXtract.clearCloudCredentials();
            setConfig(cleared);
            setConnStatus(null);
            pushNotification('info', 'Cloud Disabled', 'Credentials cleared and cloud sync disabled.');
          }}
          className="btn-secondary text-xs"
        >
          <ShieldOff className="h-4 w-4" /> Disable & Clear Credentials
        </button>
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <form onSubmit={handleSaveConfig} className="card p-5 space-y-4">
          <div className="flex items-center justify-between border-b border-slate-100 pb-3">
            <h2 className="text-sm font-semibold text-slate-900">Storage Provider Configuration</h2>
            <label className="flex items-center gap-2 text-xs font-medium text-slate-700">
              <input
                type="checkbox"
                checked={config.enabled}
                onChange={(e) => setConfig({ ...config, enabled: e.target.checked })}
                className="rounded border-slate-300 text-forest-700"
              />
              Enable Cloud Backup
            </label>
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium text-slate-700">Adapter Provider</label>
            <select
              value={config.provider}
              onChange={(e) =>
                setConfig({ ...config, provider: e.target.value as CloudConfig['provider'] })
              }
              className="input-field text-xs"
            >
              <option value="disabled">Disabled (Local Only)</option>
              <option value="local_vault">Local / Network Vault Folder (NAS / Lab Share / OneDrive)</option>
              <option value="s3_compatible">S3-Compatible Object Storage (HTTPS + SigV4)</option>
            </select>
          </div>

          {config.provider === 'local_vault' && (
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">Vault Directory Path</label>
              <div className="flex gap-2">
                <input
                  value={config.bucketOrPath}
                  onChange={(e) => setConfig({ ...config, bucketOrPath: e.target.value })}
                  placeholder="Select backup vault directory..."
                  className="input-field text-xs"
                />
                <button
                  type="button"
                  onClick={async () => {
                    const dir = await window.genomeXtract.selectDirectory('Select Backup Vault Directory');
                    if (dir) setConfig({ ...config, bucketOrPath: dir });
                  }}
                  className="btn-secondary text-xs"
                >
                  Browse
                </button>
              </div>
            </div>
          )}

          {config.provider === 's3_compatible' && (
            <div className="space-y-3">
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">HTTPS Endpoint URL</label>
                <input
                  value={config.endpoint}
                  onChange={(e) => setConfig({ ...config, endpoint: e.target.value })}
                  placeholder="https://s3.amazonaws.com or https://minio.lab.org"
                  className="input-field text-xs"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700">Bucket Name</label>
                  <input
                    value={config.bucketOrPath}
                    onChange={(e) => setConfig({ ...config, bucketOrPath: e.target.value })}
                    className="input-field text-xs"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700">Region</label>
                  <input
                    value={config.region}
                    onChange={(e) => setConfig({ ...config, region: e.target.value })}
                    className="input-field text-xs"
                  />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700">Access Key</label>
                  <input
                    value={config.accessKey}
                    onChange={(e) => setConfig({ ...config, accessKey: e.target.value })}
                    className="input-field text-xs"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700">
                    Secret Key {config.hasSecret ? '(Encrypted & Stored)' : ''}
                  </label>
                  <input
                    type="password"
                    value={secretKey}
                    onChange={(e) => setSecretKey(e.target.value)}
                    placeholder={config.hasSecret ? '•••••••• (unchanged)' : 'Enter secret key'}
                    className="input-field text-xs"
                  />
                </div>
              </div>
            </div>
          )}

          {connStatus && (
            <div
              className={`flex items-center gap-2 rounded-lg p-3 text-xs ${
                connStatus.ok ? 'bg-forest-50 text-forest-800' : 'bg-rose-50 text-rose-700'
              }`}
            >
              {connStatus.ok ? <CheckCircle2 className="h-4 w-4" /> : <AlertTriangle className="h-4 w-4" />}
              <span>{connStatus.message}</span>
            </div>
          )}

          <div className="flex justify-end gap-2 pt-2">
            <button type="button" disabled={busy} onClick={() => void handleTest()} className="btn-secondary text-xs">
              Test Connection
            </button>
            <button type="submit" className="btn-primary text-xs">
              Save Configuration
            </button>
          </div>
        </form>

        <div className="card p-5 space-y-4">
          <div className="border-b border-slate-100 pb-3">
            <h2 className="text-sm font-semibold text-slate-900">Selective Backup Scope</h2>
            <p className="text-xs text-slate-500">
              {activeProject
                ? `Target project: ${activeProject.name}`
                : 'Select a project to configure backup scope'}
            </p>
          </div>

          <div className="space-y-2.5 text-xs">
            {[
              ['Project metadata & chromosome index JSON', includeMetadata, setIncludeMetadata],
              ['GFF3 genome annotation file', includeAnnotations, setIncludeAnnotations],
              ['Split chromosome FASTA outputs', includeChromosomeFastas, setIncludeChromosomeFastas],
              ['Extracted FASTA & protein results', includeExtractionResults, setIncludeExtractionResults],
              ['CSV & TXT processing reports', includeReports, setIncludeReports],
            ].map(([label, checked, setter], idx) => (
              <label key={idx} className="flex items-center gap-2.5 text-slate-700">
                <input
                  type="checkbox"
                  checked={checked as boolean}
                  onChange={(e) => (setter as React.Dispatch<React.SetStateAction<boolean>>)(e.target.checked)}
                  className="rounded border-slate-300 text-forest-700"
                />
                <span>{label as string}</span>
              </label>
            ))}

            <label className="mt-2 flex items-start gap-2.5 rounded-lg border border-amber-200 bg-amber-50 p-3 text-amber-900">
              <input
                type="checkbox"
                checked={includeRawFastaOptIn}
                onChange={(e) => setIncludeRawFastaOptIn(e.target.checked)}
                className="mt-0.5 rounded border-amber-400 text-amber-700"
              />
              <span>
                <strong>Explicit Opt-In:</strong> Include large raw reference FASTA & .fai index (never uploaded automatically).
              </span>
            </label>
          </div>

          <button
            disabled={busy || !activeProject || !config.enabled}
            onClick={() => void handleBackup()}
            className="btn-primary w-full"
          >
            {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <CloudUpload className="h-4 w-4" />}
            Run Selected Project Backup
          </button>
        </div>
      </div>

      <div className="card overflow-hidden">
        <div className="border-b border-slate-200 bg-slate-50 px-5 py-3 text-sm font-semibold text-slate-900">
          Backup History & Recovery ({history.length})
        </div>
        {history.length === 0 ? (
          <div className="p-6 text-center text-xs text-slate-500">No cloud backups recorded yet.</div>
        ) : (
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-200 bg-white text-[11px] font-semibold uppercase text-slate-500">
              <tr>
                <th className="px-4 py-2.5">Project</th>
                <th className="px-4 py-2.5">Provider</th>
                <th className="px-4 py-2.5">Scopes</th>
                <th className="px-4 py-2.5 text-right">Files / Size</th>
                <th className="px-4 py-2.5">Status</th>
                <th className="px-4 py-2.5">Date</th>
                <th className="px-4 py-2.5 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {history.map((h) => (
                <tr key={h.id} className="hover:bg-slate-50">
                  <td className="px-4 py-2.5 font-medium text-slate-900">{h.projectName}</td>
                  <td className="px-4 py-2.5 font-mono text-slate-600">{h.provider}</td>
                  <td className="px-4 py-2.5 text-slate-600">{h.includedScopes.join(', ')}</td>
                  <td className="px-4 py-2.5 text-right font-mono">
                    {h.fileCount} ({formatBytes(h.totalBytes)})
                  </td>
                  <td className="px-4 py-2.5">
                    <span
                      className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${
                        h.status === 'completed'
                          ? 'bg-forest-50 text-forest-800'
                          : 'bg-rose-50 text-rose-700'
                      }`}
                    >
                      {h.status}
                    </span>
                    {h.conflictDetected && (
                      <span className="ml-1 rounded bg-amber-100 px-1.5 py-0.5 text-[10px] text-amber-800">
                        Hash Updated
                      </span>
                    )}
                  </td>
                  <td className="px-4 py-2.5 text-slate-500">{formatDateTime(h.createdAt)}</td>
                  <td className="px-4 py-2.5 text-right">
                    <div className="inline-flex gap-1.5">
                      {h.status === 'failed' && (
                        <button onClick={() => void handleBackup()} className="btn-secondary px-2 py-1 text-[11px]">
                          <RefreshCw className="h-3 w-3" /> Retry
                        </button>
                      )}
                      <button
                        onClick={() => void handleRestore(h.projectId)}
                        className="btn-subtle-green px-2 py-1 text-[11px]"
                      >
                        <Download className="h-3 w-3" /> Restore
                      </button>
                      <button
                        onClick={async () => {
                          await window.genomeXtract.deleteCloudBackup(h.projectId);
                          await loadCloud();
                        }}
                        className="rounded border border-rose-200 bg-rose-50 px-2 py-1 text-[11px] text-rose-700"
                      >
                        <Trash2 className="h-3 w-3" />
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
};

