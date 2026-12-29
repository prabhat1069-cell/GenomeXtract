import React, { useState } from 'react';
import {
  FolderPlus,
  FolderOpen,
  Archive,
  Trash2,
  Download,
  Edit3,
  Check,
  FolderKanban,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { EmptyState } from '../components/common/EmptyState';
import { formatBytes, formatDateTime } from '../utils/format';

export const ProjectsPage: React.FC = () => {
  const { projects, activeProject, setActiveProjectId, refreshAll, pushNotification, setActivePage } =
    useApp();

  const [showCreate, setShowCreate] = useState(false);
  const [name, setName] = useState('');
  const [organism, setOrganism] = useState('');
  const [species, setSpecies] = useState('');
  const [assemblyVersion, setAssemblyVersion] = useState('');
  const [description, setDescription] = useState('');
  const [baseDirectory, setBaseDirectory] = useState('');
  const [creating, setCreating] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editName, setEditName] = useState('');

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim() || !organism.trim() || !species.trim() || !assemblyVersion.trim()) return;
    setCreating(true);
    try {
      const created = await window.genomeXtract.createProject({
        name,
        organism,
        species,
        assemblyVersion,
        description,
        baseDirectory: baseDirectory || undefined,
      });
      await refreshAll();
      setActiveProjectId(created.id);
      setShowCreate(false);
      setName('');
      setOrganism('');
      setSpecies('');
      setAssemblyVersion('');
      setDescription('');
      pushNotification('success', 'Project Created', `Created workspace '${created.name}'`);
    } catch (err) {
      pushNotification('error', 'Creation Failed', err instanceof Error ? err.message : String(err));
    } finally {
      setCreating(false);
    }
  };

  const handleBrowseBaseDir = async () => {
    const dir = await window.genomeXtract.selectDirectory('Select Project Parent Directory');
    if (dir) setBaseDirectory(dir);
  };

  const handleRename = async (id: string) => {
    if (!editName.trim()) return;
    await window.genomeXtract.updateProject(id, { name: editName.trim() });
    setEditingId(null);
    await refreshAll();
  };

  const handleExportZip = async (projectId: string, projectName: string) => {
    const dest = await window.genomeXtract.saveFileDialog(`${projectName}_export.zip`, [
      { name: 'ZIP Archive', extensions: ['zip'] },
    ]);
    if (!dest) return;
    const res = await window.genomeXtract.exportProjectZip(projectId, dest);
    pushNotification(
      'success',
      'Project Exported',
      `Exported ${res.fileCount} item(s) to ${res.zipPath}`
    );
  };

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-xl font-bold text-slate-900">Genome Projects</h1>
          <p className="mt-0.5 text-sm text-slate-600">
            Organize reference assemblies, chromosome splits, annotations, and extraction histories.
          </p>
        </div>
        <button onClick={() => setShowCreate((v) => !v)} className="btn-primary">
          <FolderPlus className="h-4 w-4" /> New Genome Project
        </button>
      </div>

      {showCreate && (
        <form onSubmit={handleCreate} className="card space-y-4 p-5">
          <h2 className="text-sm font-semibold text-slate-900">Create New Genome Project</h2>
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">Project Name *</label>
              <input
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g., Oryza sativa Nipponbare Analysis"
                className="input-field"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">Organism *</label>
              <input
                required
                value={organism}
                onChange={(e) => setOrganism(e.target.value)}
                placeholder="e.g., Rice"
                className="input-field"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">Species *</label>
              <input
                required
                value={species}
                onChange={(e) => setSpecies(e.target.value)}
                placeholder="e.g., Oryza sativa"
                className="input-field"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">
                Assembly / Version *
              </label>
              <input
                required
                value={assemblyVersion}
                onChange={(e) => setAssemblyVersion(e.target.value)}
                placeholder="e.g., IRGSP-1.0"
                className="input-field"
              />
            </div>
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium text-slate-700">
              Custom Project Directory (Optional)
            </label>
            <div className="flex gap-2">
              <input
                value={baseDirectory}
                onChange={(e) => setBaseDirectory(e.target.value)}
                placeholder="Default: Documents/GenomeXtract/Projects"
                className="input-field"
              />
              <button type="button" onClick={handleBrowseBaseDir} className="btn-secondary shrink-0">
                Browse
              </button>
            </div>
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium text-slate-700">Description</label>
            <textarea
              rows={2}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Research notes, tissue/cultivar details, or experiment scope"
              className="input-field"
            />
          </div>

          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setShowCreate(false)} className="btn-secondary">
              Cancel
            </button>
            <button type="submit" disabled={creating} className="btn-primary">
              {creating ? 'Creating...' : 'Create Project'}
            </button>
          </div>
        </form>
      )}

      {projects.length === 0 ? (
        <EmptyState
          icon={FolderKanban}
          title="No Genome Projects Found"
          description="Create a project to initialize its local workspace folders (Reference, FASTA_Chromosomes, Reports, Extractions) and SQLite metadata."
          actionLabel="Create Genome Project"
          onAction={() => setShowCreate(true)}
        />
      ) : (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          {projects.map((p) => {
            const isActive = activeProject?.id === p.id;
            return (
              <div
                key={p.id}
                className={`card flex flex-col justify-between p-5 transition-all ${
                  isActive ? 'ring-2 ring-forest-600' : ''
                }`}
              >
                <div>
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0 flex-1">
                      {editingId === p.id ? (
                        <div className="flex items-center gap-2">
                          <input
                            value={editName}
                            onChange={(e) => setEditName(e.target.value)}
                            className="input-field py-1 text-sm"
                          />
                          <button onClick={() => void handleRename(p.id)} className="btn-primary px-2.5 py-1">
                            <Check className="h-4 w-4" />
                          </button>
                        </div>
                      ) : (
                        <div className="flex items-center gap-2">
                          <h3 className="truncate text-base font-bold text-slate-900">{p.name}</h3>
                          {isActive && (
                            <span className="rounded-full bg-forest-100 px-2 py-0.5 text-[10px] font-semibold text-forest-800">
                              ACTIVE
                            </span>
                          )}
                          {p.status === 'archived' && (
                            <span className="rounded-full bg-slate-200 px-2 py-0.5 text-[10px] font-semibold text-slate-700">
                              ARCHIVED
                            </span>
                          )}
                        </div>
                      )}
                      <p className="mt-0.5 text-xs text-slate-600">
                        {p.organism}
                        {p.species ? (
                          <>
                            {' '}
                            (<em>{p.species}</em>)
                          </>
                        ) : null}
                        {p.assemblyVersion ? (
                          <>
                            {' '}
                            · Assembly{' '}
                            <span className="font-mono font-medium">{p.assemblyVersion}</span>
                          </>
                        ) : null}
                      </p>
                    </div>
                  </div>

                  <div className="mt-4 grid grid-cols-2 gap-2 rounded-lg bg-slate-50 p-3 text-xs">
                    <div>
                      <span className="text-slate-500">Reference FASTA:</span>
                      <div className="truncate font-medium text-slate-800">
                        {p.referenceFastaPath ? formatBytes(p.referenceFastaSize) : 'Not imported'}
                      </div>
                    </div>
                    <div>
                      <span className="text-slate-500">FASTA Index (.fai):</span>
                      <div className="font-medium text-slate-800">
                        {p.faiValid ? 'Valid & Indexed' : p.faiIndexPath ? 'Unverified' : 'Not indexed'}
                      </div>
                    </div>
                    <div>
                      <span className="text-slate-500">GFF3 Annotation:</span>
                      <div className="truncate font-medium text-slate-800">
                        {p.gff3Path ? formatBytes(p.gff3Size) : 'Not imported'}
                      </div>
                    </div>
                    <div>
                      <span className="text-slate-500">Updated:</span>
                      <div className="text-slate-700">{formatDateTime(p.updatedAt)}</div>
                    </div>
                  </div>

                  <p className="mt-2 truncate font-mono text-[11px] text-slate-400" title={p.projectDir}>
                    {p.projectDir}
                  </p>
                </div>

                <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-3">
                  <div className="flex flex-wrap gap-1.5">
                    {!isActive && (
                      <button
                        onClick={() => {
                          setActiveProjectId(p.id);
                          setActivePage('fasta-manager');
                        }}
                        className="btn-subtle-green px-2.5 py-1 text-xs"
                      >
                        Open
                      </button>
                    )}
                    <button
                      onClick={() => void window.genomeXtract.openPathInExplorer(p.projectDir)}
                      className="btn-secondary px-2.5 py-1 text-xs"
                    >
                      <FolderOpen className="h-3.5 w-3.5" /> Folder
                    </button>
                    <button
                      onClick={() => {
                        setEditingId(p.id);
                        setEditName(p.name);
                      }}
                      className="btn-secondary px-2.5 py-1 text-xs"
                    >
                      <Edit3 className="h-3.5 w-3.5" /> Rename
                    </button>
                    <button
                      onClick={() => void handleExportZip(p.id, p.name)}
                      className="btn-secondary px-2.5 py-1 text-xs"
                    >
                      <Download className="h-3.5 w-3.5" /> Export ZIP
                    </button>
                  </div>

                  <div className="flex gap-1.5">
                    <button
                      onClick={async () => {
                        await window.genomeXtract.updateProject(p.id, {
                          status: p.status === 'active' ? 'archived' : 'active',
                        });
                        await refreshAll();
                      }}
                      className="btn-secondary px-2.5 py-1 text-xs"
                      title={p.status === 'active' ? 'Archive Project' : 'Restore Active'}
                    >
                      <Archive className="h-3.5 w-3.5" />
                    </button>
                    <button
                      onClick={async () => {
                        await window.genomeXtract.deleteProject(p.id);
                        await refreshAll();
                      }}
                      className="rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-1 text-xs text-rose-700 hover:bg-rose-100"
                      title="Remove project from database (keeps original source files on disk)"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};

