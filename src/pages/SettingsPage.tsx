import React, { useEffect, useState } from 'react';
import { Monitor, Moon, Save, Sun, Trash2 } from 'lucide-react';
import { useApp } from '../context/AppContext';
import type { AppSettings } from '../../shared/types';

type ColorTheme = AppSettings['colorTheme'];

const THEME_OPTIONS: { value: ColorTheme; label: string; Icon: React.FC<{ className?: string }> }[] =
  [
    { value: 'light', label: 'Light', Icon: Sun },
    { value: 'dark', label: 'Dark', Icon: Moon },
    { value: 'system', label: 'System', Icon: Monitor },
  ];

export const SettingsPage: React.FC = () => {
  const { settings, setColorTheme, refreshAll, pushNotification } = useApp();
  const [form, setForm] = useState<AppSettings | null>(settings);

  useEffect(() => {
    if (settings) setForm(settings);
  }, [settings]);

  if (!form) return null;

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    await window.genomeXtract.saveSettings(form);
    await refreshAll();
    pushNotification('success', 'Settings Saved', 'Application preferences persisted to SQLite.');
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-bold text-slate-900 dark:text-slate-100">
          Application Settings
        </h1>
        <p className="mt-0.5 text-sm text-slate-600 dark:text-slate-400">
          Configure project storage locations, appearance, streaming chunk sizes for multi-GB FASTA
          files, and cleanup policies.
        </p>
      </div>

      <form onSubmit={handleSave} className="max-w-3xl space-y-5">
        {/* ── Appearance ───────────────────────────────────────────── */}
        <section className="card p-6">
          <h2 className="mb-4 text-sm font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
            Appearance
          </h2>

          <div>
            <label className="mb-2 block text-xs font-medium text-slate-700 dark:text-slate-300">
              Colour Theme
            </label>
            <div className="flex gap-3">
              {THEME_OPTIONS.map(({ value, label, Icon }) => {
                const active = form.colorTheme === value;
                return (
                  <button
                    key={value}
                    type="button"
                    onClick={() => {
                      setForm({ ...form, colorTheme: value });
                      void setColorTheme(value);
                    }}
                    className={[
                      'flex flex-1 flex-col items-center gap-1.5 rounded-xl border-2 py-3 text-xs font-medium transition-colors',
                      active
                        ? 'border-forest-600 bg-forest-50 text-forest-800 dark:border-forest-400 dark:bg-forest-900/60 dark:text-forest-200'
                        : 'border-slate-200 bg-white text-slate-700 hover:border-slate-300 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300 dark:hover:border-slate-500 dark:hover:bg-slate-700',
                    ].join(' ')}
                  >
                    <Icon className="h-5 w-5" />
                    {label}
                  </button>
                );
              })}
            </div>
            <p className="mt-2 text-xs text-slate-500 dark:text-slate-400">
              Applies immediately. <strong>System</strong> follows your OS dark/light preference automatically.
            </p>
          </div>
        </section>

        {/* ── Storage Paths ─────────────────────────────────────────── */}
        <section className="card p-6">
          <h2 className="mb-4 text-sm font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
            Storage Paths
          </h2>

          <div className="space-y-4">
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-300">
                Default Projects Directory
              </label>
              <div className="flex gap-2">
                <input
                  value={form.defaultProjectsDir}
                  onChange={(e) => setForm({ ...form, defaultProjectsDir: e.target.value })}
                  className="input-field font-mono text-xs"
                />
                <button
                  type="button"
                  onClick={async () => {
                    const d = await window.genomeXtract.selectDirectory(
                      'Select Default Projects Directory'
                    );
                    if (d) setForm({ ...form, defaultProjectsDir: d });
                  }}
                  className="btn-secondary text-xs"
                >
                  Browse
                </button>
              </div>
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-300">
                Default Outputs Directory
              </label>
              <div className="flex gap-2">
                <input
                  value={form.defaultOutputsDir}
                  onChange={(e) => setForm({ ...form, defaultOutputsDir: e.target.value })}
                  className="input-field font-mono text-xs"
                />
                <button
                  type="button"
                  onClick={async () => {
                    const d = await window.genomeXtract.selectDirectory(
                      'Select Default Outputs Directory'
                    );
                    if (d) setForm({ ...form, defaultOutputsDir: d });
                  }}
                  className="btn-secondary text-xs"
                >
                  Browse
                </button>
              </div>
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-300">
                Managed R Library Directory (Mode B)
              </label>
              <div className="flex gap-2">
                <input
                  value={form.managedRLibraryDir}
                  onChange={(e) => setForm({ ...form, managedRLibraryDir: e.target.value })}
                  className="input-field font-mono text-xs"
                />
                <button
                  type="button"
                  onClick={async () => {
                    const d = await window.genomeXtract.selectDirectory(
                      'Select Managed R Library Directory'
                    );
                    if (d) setForm({ ...form, managedRLibraryDir: d });
                  }}
                  className="btn-secondary text-xs"
                >
                  Browse
                </button>
              </div>
            </div>
          </div>
        </section>

        {/* ── Performance ───────────────────────────────────────────── */}
        <section className="card p-6">
          <h2 className="mb-4 text-sm font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
            Performance
          </h2>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-300">
                FASTA Streaming Chunk Size (Lines)
              </label>
              <input
                type="number"
                min={5000}
                max={250000}
                step={5000}
                value={form.streamChunkLines}
                onChange={(e) => setForm({ ...form, streamChunkLines: Number(e.target.value) })}
                className="input-field font-mono text-xs"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-300">
                Max Concurrent Background Jobs
              </label>
              <input
                type="number"
                min={1}
                max={8}
                value={form.maxConcurrentJobs}
                onChange={(e) => setForm({ ...form, maxConcurrentJobs: Number(e.target.value) })}
                className="input-field font-mono text-xs"
              />
            </div>
          </div>

          <label className="mt-4 flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300">
            <input
              type="checkbox"
              checked={form.cleanupTempOnExit}
              onChange={(e) => setForm({ ...form, cleanupTempOnExit: e.target.checked })}
              className="rounded border-slate-300 text-forest-700"
            />
            Automatically clean temporary IPC JSON files when closing GenomeXtract
          </label>
        </section>

        {/* ── Actions ───────────────────────────────────────────────── */}
        <div className="flex items-center justify-between">
          <button
            type="button"
            onClick={async () => {
              const res = await window.genomeXtract.cleanupTemp();
              pushNotification(
                'info',
                'Temporary Files Cleaned',
                `Removed ${res.removedCount} temporary item(s).`
              );
            }}
            className="btn-secondary text-xs"
          >
            <Trash2 className="h-3.5 w-3.5" /> Clean Temp Files Now
          </button>

          <button type="submit" className="btn-primary text-xs">
            <Save className="h-4 w-4" /> Save Settings
          </button>
        </div>
      </form>
    </div>
  );
};
