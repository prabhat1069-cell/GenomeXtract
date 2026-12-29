import React, { useState } from 'react';
import { UploadCloud } from 'lucide-react';

interface FileDropZoneProps {
  title: string;
  subtitle: string;
  acceptExtensions: string[];
  onFileSelected: (filePath: string) => void;
  onBrowseClick: () => Promise<void>;
  disabled?: boolean;
}

export const FileDropZone: React.FC<FileDropZoneProps> = ({
  title,
  subtitle,
  acceptExtensions,
  onFileSelected,
  onBrowseClick,
  disabled = false,
}) => {
  const [dragging, setDragging] = useState(false);

  const handleDrop = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setDragging(false);
    if (disabled) return;
    const files = e.dataTransfer.files;
    if (!files || files.length === 0) return;
    const f = files[0] as File & { path?: string };
    if (f.path) {
      const lower = f.path.toLowerCase();
      if (acceptExtensions.some((ext) => lower.endsWith(ext))) {
        onFileSelected(f.path);
      } else {
        onFileSelected(f.path);
      }
    }
  };

  return (
    <div
      onDragOver={(e) => {
        e.preventDefault();
        if (!disabled) setDragging(true);
      }}
      onDragLeave={() => setDragging(false)}
      onDrop={handleDrop}
      className={`flex flex-col items-center justify-center rounded-xl border-2 border-dashed p-8 text-center transition-colors ${
        dragging
          ? 'border-forest-600 bg-forest-50'
          : 'border-slate-300 bg-slate-50/70 hover:border-forest-400 hover:bg-forest-50/40'
      } ${disabled ? 'opacity-60' : ''}`}
    >
      <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-full bg-white text-forest-700 shadow-sm ring-1 ring-slate-200">
        <UploadCloud className="h-6 w-6" />
      </div>
      <p className="text-sm font-semibold text-slate-900">{title}</p>
      <p className="mt-1 text-xs text-slate-500">{subtitle}</p>
      <button
        type="button"
        disabled={disabled}
        onClick={() => void onBrowseClick()}
        className="btn-primary mt-4"
      >
        Browse Windows File System
      </button>
    </div>
  );
};

