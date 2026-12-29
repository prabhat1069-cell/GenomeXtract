import React, { useEffect, useState } from 'react';
import { Compass, Search, Loader2 } from 'lucide-react';
import { ResponsiveContainer, AreaChart, Area, XAxis, YAxis, Tooltip, CartesianGrid } from 'recharts';
import { useApp } from '../context/AppContext';
import { EmptyState } from '../components/common/EmptyState';
import { formatBp, formatNumber } from '../utils/format';

interface RegionResult {
  seqId: string;
  chromLength: number;
  totalGenesOnChrom: number;
  regionStart: number;
  regionEnd: number;
  totalOverlapping: number;
  densityBins: Array<{ binIndex: number; start: number; end: number; label: string; geneCount: number }>;
  overlappingFeatures: Array<{
    id: string;
    name: string;
    type: string;
    seqId: string;
    start: number;
    end: number;
    strand: string;
    length: number;
  }>;
}

export const GenomeExplorerPage: React.FC = () => {
  const { activeProject, chromosomes, pushNotification, setActivePage } = useApp();
  const [selectedChr, setSelectedChr] = useState('');
  const [regionStart, setRegionStart] = useState('1');
  const [regionEnd, setRegionEnd] = useState('100000');
  const [loading, setLoading] = useState(false);
  const [data, setData] = useState<RegionResult | null>(null);

  useEffect(() => {
    if (chromosomes.length > 0 && !selectedChr) {
      setSelectedChr(chromosomes[0].seqId);
      setRegionEnd(String(Math.min(chromosomes[0].length, 250000)));
    }
  }, [chromosomes, selectedChr]);

  if (!activeProject || chromosomes.length === 0 || !activeProject.gff3Path) {
    return (
      <EmptyState
        icon={Compass}
        title="FASTA and GFF3 Required for Genome Explorer"
        description="Import both a reference FASTA and a GFF3 annotation file to browse chromosome gene density and genomic coordinate windows."
        actionLabel={!activeProject?.referenceFastaPath ? 'Open FASTA Manager' : 'Open GFF3 Explorer'}
        onAction={() =>
          setActivePage(!activeProject?.referenceFastaPath ? 'fasta-manager' : 'gff3-explorer')
        }
      />
    );
  }

  const activeChrObj = chromosomes.find((c) => c.seqId === selectedChr) || chromosomes[0];

  const handleInspect = async () => {
    setLoading(true);
    try {
      const res = (await window.genomeXtract.exploreChromosome({
        projectId: activeProject.id,
        seqId: activeChrObj.seqId,
        chromLength: activeChrObj.length,
        regionStart: Math.max(1, parseInt(regionStart, 10) || 1),
        regionEnd: Math.min(activeChrObj.length, parseInt(regionEnd, 10) || activeChrObj.length),
        bins: 40,
      })) as RegionResult;
      setData(res);
    } catch (err) {
      pushNotification('error', 'Explore Failed', err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-bold text-slate-900">Chromosome-wise Genome Explorer</h1>
        <p className="mt-0.5 text-sm text-slate-600">
          Inspect gene density across chromosome coordinates and search overlapping GFF3 features in any window.
        </p>
      </div>

      <div className="card flex flex-wrap items-end gap-4 p-5">
        <div className="min-w-[200px] flex-1">
          <label className="mb-1 block text-xs font-medium text-slate-700">Chromosome / Scaffold</label>
          <select
            value={activeChrObj.seqId}
            onChange={(e) => {
              const next = chromosomes.find((c) => c.seqId === e.target.value);
              setSelectedChr(e.target.value);
              if (next) {
                setRegionStart('1');
                setRegionEnd(String(Math.min(next.length, 250000)));
              }
            }}
            className="input-field"
          >
            {chromosomes.map((c) => (
              <option key={c.id} value={c.seqId}>
                {c.seqId} ({formatBp(c.length)})
              </option>
            ))}
          </select>
        </div>

        <div className="w-40">
          <label className="mb-1 block text-xs font-medium text-slate-700">Region Start (1-based)</label>
          <input
            type="number"
            min={1}
            max={activeChrObj.length}
            value={regionStart}
            onChange={(e) => setRegionStart(e.target.value)}
            className="input-field font-mono"
          />
        </div>

        <div className="w-40">
          <label className="mb-1 block text-xs font-medium text-slate-700">Region End</label>
          <input
            type="number"
            min={1}
            max={activeChrObj.length}
            value={regionEnd}
            onChange={(e) => setRegionEnd(e.target.value)}
            className="input-field font-mono"
          />
        </div>

        <button disabled={loading} onClick={() => void handleInspect()} className="btn-primary">
          {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Search className="h-4 w-4" />}
          Inspect Region
        </button>
      </div>

      {data && (
        <>
          <div className="card p-5">
            <div className="mb-3 flex items-center justify-between">
              <div>
                <h2 className="text-sm font-semibold text-slate-900">
                  Gene Density Across {data.seqId}
                </h2>
                <p className="text-xs text-slate-500">
                  Chromosome length: {formatNumber(data.chromLength)} bp · Total genes on chromosome:{' '}
                  {formatNumber(data.totalGenesOnChrom)}
                </p>
              </div>
              <span className="rounded-md bg-forest-50 px-2.5 py-1 text-xs font-medium text-forest-800">
                Window {formatNumber(data.regionStart)}–{formatNumber(data.regionEnd)} ({data.totalOverlapping} features)
              </span>
            </div>

            <div className="h-56 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={data.densityBins}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                  <XAxis dataKey="label" tick={{ fontSize: 10, fill: '#64748b' }} />
                  <YAxis allowDecimals={false} tick={{ fontSize: 10, fill: '#64748b' }} />
                  <Tooltip
                    formatter={(val: number) => [`${val} genes`, 'Gene Density']}
                    labelFormatter={(_l, payload) =>
                      payload && payload[0]
                        ? `${formatNumber(payload[0].payload.start)} – ${formatNumber(payload[0].payload.end)} bp`
                        : ''
                    }
                  />
                  <Area
                    type="monotone"
                    dataKey="geneCount"
                    stroke="#1b523a"
                    fill="#b6dac6"
                    strokeWidth={2}
                  />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          </div>

          <div className="card overflow-hidden">
            <div className="border-b border-slate-200 bg-slate-50 px-5 py-3 text-sm font-semibold text-slate-900">
              Overlapping Features in Window ({data.overlappingFeatures.length} shown of {data.totalOverlapping})
            </div>
            <div className="max-h-96 overflow-auto">
              <table className="w-full text-left text-xs">
                <thead className="sticky top-0 bg-white text-[11px] font-semibold uppercase text-slate-500 shadow-sm">
                  <tr>
                    <th className="px-4 py-2.5">Type</th>
                    <th className="px-4 py-2.5">ID</th>
                    <th className="px-4 py-2.5">Name</th>
                    <th className="px-4 py-2.5 text-right">Start</th>
                    <th className="px-4 py-2.5 text-right">End</th>
                    <th className="px-4 py-2.5 text-center">Strand</th>
                    <th className="px-4 py-2.5 text-right">Length</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {data.overlappingFeatures.map((f, idx) => (
                    <tr key={`${f.id}_${idx}`} className="hover:bg-slate-50">
                      <td className="px-4 py-2">
                        <span className="rounded bg-forest-50 px-2 py-0.5 font-mono text-[11px] text-forest-800">
                          {f.type}
                        </span>
                      </td>
                      <td className="px-4 py-2 font-mono text-slate-900">{f.id || '—'}</td>
                      <td className="px-4 py-2 text-slate-700">{f.name || '—'}</td>
                      <td className="px-4 py-2 text-right font-mono">{formatNumber(f.start)}</td>
                      <td className="px-4 py-2 text-right font-mono">{formatNumber(f.end)}</td>
                      <td className="px-4 py-2 text-center font-mono">{f.strand}</td>
                      <td className="px-4 py-2 text-right font-mono">{formatNumber(f.length)} bp</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}
    </div>
  );
};

