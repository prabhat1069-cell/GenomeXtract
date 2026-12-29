import React from 'react';
import {
  FolderKanban,
  FileCode2,
  Layers,
  Dna,
  GitBranch,
  CheckCircle2,
  Plus,
  Upload,
  Scissors,
  FileSpreadsheet,
  Search,
  Play,
  HardDrive,
  Cpu,
} from 'lucide-react';
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
} from 'recharts';
import { useApp } from '../context/AppContext';
import { StatCard } from '../components/common/StatCard';
import { EmptyState } from '../components/common/EmptyState';
import { formatBp, formatBytes, formatDateTime, formatNumber } from '../utils/format';

export const DashboardPage: React.FC = () => {
  const { stats, projects, jobs, chromosomes, runtime, activeProject, setActivePage, setActiveProjectId } =
    useApp();

  const chromChartData = chromosomes.slice(0, 20).map((c) => ({
    name: c.seqId.length > 14 ? `${c.seqId.slice(0, 12)}…` : c.seqId,
    lengthMb: Number((c.length / 1_000_000).toFixed(3)),
    lengthBp: c.length,
    gc: c.gcContent ?? 0,
  }));

  const jobActivityByType = Object.entries(
    jobs.reduce<Record<string, number>>((acc, j) => {
      acc[j.jobType] = (acc[j.jobType] || 0) + 1;
      return acc;
    }, {})
  ).map(([type, count]) => ({
    name: type.replace(/_/g, ' '),
    count,
  }));

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold text-slate-900">Research Workspace Dashboard</h1>
          <p className="mt-0.5 text-sm text-slate-600">
            Real-time metrics computed exclusively from your imported genomes, annotations, and local jobs.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button onClick={() => setActivePage('projects')} className="btn-primary">
            <Plus className="h-4 w-4" /> Create Project
          </button>
          <button onClick={() => setActivePage('fasta-manager')} className="btn-secondary">
            <Upload className="h-4 w-4" /> Import FASTA
          </button>
          <button onClick={() => setActivePage('chromosome-splitter')} className="btn-secondary">
            <Scissors className="h-4 w-4" /> Split Chromosomes
          </button>
          <button onClick={() => setActivePage('gff3-explorer')} className="btn-secondary">
            <FileSpreadsheet className="h-4 w-4" /> Import GFF3
          </button>
          <button onClick={() => setActivePage('gene-explorer')} className="btn-secondary">
            <Search className="h-4 w-4" /> Explore Genes
          </button>
          <button onClick={() => setActivePage('sequence-extraction')} className="btn-subtle-green">
            <Play className="h-4 w-4" /> Start Extraction
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4 xl:grid-cols-7">
        <StatCard label="Genome Projects" value={formatNumber(stats.totalProjects)} icon={FolderKanban} />
        <StatCard label="FASTA Files" value={formatNumber(stats.totalFastaFiles)} icon={FileCode2} />
        <StatCard label="Chromosomes" value={formatNumber(stats.totalChromosomes)} icon={Layers} />
        <StatCard label="Annotated Genes" value={formatNumber(stats.totalAnnotatedGenes)} icon={Dna} />
        <StatCard label="Transcripts" value={formatNumber(stats.totalTranscripts)} icon={GitBranch} />
        <StatCard label="Extracted Seqs" value={formatNumber(stats.totalExtractedSequences)} icon={CheckCircle2} />
        <StatCard
          label="Completed Jobs"
          value={formatNumber(stats.totalCompletedJobs)}
          sublabel={formatBytes(stats.totalStorageBytes)}
          icon={HardDrive}
          accent="slate"
        />
      </div>

      {projects.length === 0 ? (
        <EmptyState
          icon={FolderKanban}
          title="No Genome Projects Created Yet"
          description="GenomeXtract never preloads sample data or fabricated metrics. Create a genome project and import your reference FASTA and GFF3 files to begin."
          actionLabel="Create First Genome Project"
          onAction={() => setActivePage('projects')}
          secondaryActionLabel="Check R Runtime"
          onSecondaryAction={() => setActivePage('runtime-manager')}
        />
      ) : (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
          <div className="card p-5 lg:col-span-2">
            <div className="mb-4 flex items-center justify-between">
              <div>
                <h2 className="text-sm font-semibold text-slate-900">
                  Chromosome / Scaffold Length Distribution
                </h2>
                <p className="text-xs text-slate-500">
                  {activeProject
                    ? `Active project: ${activeProject.name} (${chromosomes.length} detected records)`
                    : 'Select a project to inspect chromosome sizes'}
                </p>
              </div>
              {activeProject && chromosomes.length > 0 && (
                <span className="rounded-md bg-forest-50 px-2.5 py-1 text-xs font-medium text-forest-800">
                  Total: {formatBp(chromosomes.reduce((a, c) => a + c.length, 0))}
                </span>
              )}
            </div>
            {chromChartData.length === 0 ? (
              <div className="flex h-60 items-center justify-center rounded-lg border border-dashed border-slate-200 bg-slate-50 text-xs text-slate-500">
                Import and validate a reference FASTA file in FASTA Manager to display chromosome lengths.
              </div>
            ) : (
              <div className="h-64 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={chromChartData}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                    <XAxis dataKey="name" tick={{ fontSize: 11, fill: '#475569' }} />
                    <YAxis
                      tick={{ fontSize: 11, fill: '#475569' }}
                      label={{ value: 'Mb', angle: -90, position: 'insideLeft', style: { fontSize: 11 } }}
                    />
                    <Tooltip
                      formatter={(val: number, _name: string, props) => [
                        `${val} Mb (${formatNumber(props.payload.lengthBp)} bp)`,
                        'Length',
                      ]}
                    />
                    <Bar dataKey="lengthMb" fill="#216547" radius={[4, 4, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            )}
          </div>

          <div className="card flex flex-col justify-between p-5">
            <div>
              <h2 className="text-sm font-semibold text-slate-900">R / Bioconductor Runtime</h2>
              <p className="mt-0.5 text-xs text-slate-500">Local genomic processing engine status</p>
              <div className="mt-4 space-y-2.5 text-xs">
                <div className="flex justify-between border-b border-slate-100 pb-2">
                  <span className="text-slate-500">Status</span>
                  <span className="font-semibold text-slate-900">{runtime?.status ?? 'Checking...'}</span>
                </div>
                <div className="flex justify-between border-b border-slate-100 pb-2">
                  <span className="text-slate-500">Mode</span>
                  <span className="font-medium capitalize text-slate-800">{runtime?.mode ?? '—'}</span>
                </div>
                <div className="flex justify-between border-b border-slate-100 pb-2">
                  <span className="text-slate-500">R Version</span>
                  <span className="font-mono text-slate-800">{runtime?.rVersion ?? 'Not found'}</span>
                </div>
                <div className="flex justify-between border-b border-slate-100 pb-2">
                  <span className="text-slate-500">Installed Packages</span>
                  <span className="font-medium text-forest-700">
                    {runtime ? `${runtime.installedCount}/${runtime.packages.length}` : '—'}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-500">Storage Used</span>
                  <span className="font-medium text-slate-800">{formatBytes(stats.totalStorageBytes)}</span>
                </div>
              </div>
            </div>
            <button
              onClick={() => setActivePage('runtime-manager')}
              className="btn-secondary mt-4 w-full text-xs"
            >
              <Cpu className="h-3.5 w-3.5" /> Open Runtime Manager
            </button>
          </div>
        </div>
      )}

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <div className="card p-5">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="text-sm font-semibold text-slate-900">Recent Genome Projects</h2>
            <button
              onClick={() => setActivePage('projects')}
              className="text-xs font-medium text-forest-700 hover:underline"
            >
              Manage all
            </button>
          </div>
          {projects.length === 0 ? (
            <p className="py-6 text-center text-xs text-slate-500">No projects created yet.</p>
          ) : (
            <div className="divide-y divide-slate-100">
              {projects.slice(0, 5).map((p) => (
                <div
                  key={p.id}
                  onClick={() => setActiveProjectId(p.id)}
                  className="flex cursor-pointer items-center justify-between py-2.5 hover:bg-slate-50"
                >
                  <div>
                    <div className="text-sm font-medium text-slate-900">{p.name}</div>
                    <div className="text-xs text-slate-500">
                      {p.organism}
                      {p.assemblyVersion ? ` · ${p.assemblyVersion}` : ''}
                    </div>
                  </div>
                  <div className="text-right text-xs text-slate-500">
                    <div>{p.referenceFastaPath ? formatBytes(p.referenceFastaSize) : 'No FASTA'}</div>
                    <div>{p.gff3Path ? 'GFF3 loaded' : 'No GFF3'}</div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="card p-5">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="text-sm font-semibold text-slate-900">Processing Activity & Recent Jobs</h2>
            <button
              onClick={() => setActivePage('processing-jobs')}
              className="text-xs font-medium text-forest-700 hover:underline"
            >
              View all jobs
            </button>
          </div>
          {jobs.length === 0 ? (
            <p className="py-6 text-center text-xs text-slate-500">
              No processing jobs have been executed yet.
            </p>
          ) : (
            <div className="space-y-4">
              {jobActivityByType.length > 0 && (
                <div className="h-32 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={jobActivityByType}>
                      <XAxis dataKey="name" tick={{ fontSize: 10, fill: '#64748b' }} />
                      <YAxis allowDecimals={false} tick={{ fontSize: 10, fill: '#64748b' }} />
                      <Tooltip />
                      <Bar dataKey="count" fill="#31805b" radius={[3, 3, 0, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              )}
              <div className="divide-y divide-slate-100">
                {jobs.slice(0, 4).map((j) => (
                  <div key={j.id} className="flex items-center justify-between py-2 text-xs">
                    <div>
                      <span className="font-medium capitalize text-slate-800">
                        {j.jobType.replace(/_/g, ' ')}
                      </span>
                      <span className="ml-2 text-slate-400">{j.projectName || 'System'}</span>
                    </div>
                    <div className="flex items-center gap-2">
                      <span
                        className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${j.status === 'completed'
                          ? 'bg-forest-50 text-forest-800'
                          : j.status === 'failed'
                            ? 'bg-rose-50 text-rose-700'
                            : 'bg-amber-50 text-amber-800'
                          }`}
                      >
                        {j.status}
                      </span>
                      <span className="text-slate-400">{formatDateTime(j.startTime)}</span>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

