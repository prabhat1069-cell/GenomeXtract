# Session Notes & Changes — 2026-12-01

## 1. Dark Mode Switch & Readability Fixes

### Issues Reported
1. **Dark mode switch not working immediately** — Clicking Light / Dark / System in Settings only updated local form state until "Save Settings" was clicked.
2. **Dark mode readability** — Headings, cards, tables, and SVG labels without explicit `dark:` classes had low contrast; opacity-modified backgrounds (`bg-slate-50/70`, `bg-forest-50/70`, `bg-forest-50/60`, `bg-white/80`, `bg-forest-100`) stayed light grey-white on dark backgrounds.

### Fixes Implemented
- **Immediate Theme Switching (`src/context/AppContext.tsx`, `src/pages/SettingsPage.tsx`)**:
  - Added `setColorTheme(theme)` in `AppContext` to update React state and persist `colorTheme` to SQLite immediately when clicking **Light**, **Dark**, or **System**.
  - Synced `document.documentElement.style.colorScheme` (`dark` / `light`) and added a `matchMedia('(prefers-color-scheme: dark)')` listener when `System` mode is active.
- **High-Contrast Dark Mode Styles (`src/index.css`, `src/pages/GeneStructureViewerPage.tsx`)**:
  - Added `.dark` fallback rules in `@layer components` of `src/index.css` for `bg-white`, `bg-white/80`, `bg-slate-50`, `bg-slate-50/70`, `bg-slate-100`, `bg-forest-50`, `bg-forest-50/60`, `bg-forest-50/70`, `bg-forest-100`, `bg-amber-50`, `bg-rose-50`, `bg-rose-50/80`, `bg-emerald-50`, text colors (`text-slate-900`–`500`, `text-forest-*`), borders, dividers, and hover states.
  - Updated SVG coordinate text, transcript labels, and CDS rectangles in `GeneStructureViewerPage.tsx` to use `fill-slate-600 dark:fill-slate-300`, `fill-slate-800 dark:fill-slate-100`, and `fill-forest-700 dark:fill-forest-500`.

---

## 2. RStudio Integration (New Section After Overview)

### How It Works
1. **Sidebar Section (`RStudio Integration` → `RStudio Link`)**:
   - Placed directly after **Overview** in `src/components/layout/Sidebar.tsx`.
2. **RStudio Discovery & Linking (`electron/services/rstudioManager.ts`)**:
   - Auto-detects `rstudio.exe` on Windows (`Program Files\RStudio`, `%LOCALAPPDATA%\Programs\RStudio`, `PATH`, and Windows Registry) or lets the user browse for `rstudio.exe` manually.
   - Persists `rstudioExecutablePath` in SQLite `settings`.
3. **Project Workspace Linking**:
   - Generates `<projectDir>/<project_name>.Rproj` for the active GenomeXtract project.
   - Optionally writes `.Renviron` in `<projectDir>` with `R_LIBS_USER` pointing to GenomeXtract's active R library (Mode A or Mode B Managed Library), so Bioconductor packages (`Biostrings`, `GenomicRanges`, `rtracklayer`, `Rsamtools`, `GenomicFeatures`) work seamlessly in RStudio.
   - Generates `<projectDir>/scripts/genomextract_workspace.R` pre-populated with active project paths (`FASTA_PATH`, `FAI_PATH`, `GFF3_PATH`, `OUTPUTS_DIR`) and ready-to-run Bioconductor snippets.
4. **One-Click Launch**:
   - **Open Project in RStudio** launches `rstudio.exe` with the `.Rproj` file.
   - **Open Workspace Script** / **Open Extraction in RStudio** opens generated `.R` scripts directly in RStudio.
