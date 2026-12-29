import { formatNumber } from './format';
import type { GeneHierarchyDetail } from '../../shared/types';

function escXml(str: string): string {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

/**
 * Build a self-contained, white-background SVG diagram of a gene's structure
 * suitable for direct JPEG rasterization or standalone export.
 */
export function buildGeneStructureSvg(detail: GeneHierarchyDetail): string {
  const svgWidth = 920;
  const padX = 36;
  const drawWidth = svgWidth - padX * 2;
  const gStart = detail.gene.start;
  const gLen = Math.max(1, detail.gene.end - detail.gene.start + 1);
  const toX = (pos: number) => padX + ((pos - gStart) / gLen) * drawWidth;

  const headerH = 66;
  const rulerY = headerH + 26;
  const rowH = 58;
  const rowCount = Math.max(1, detail.transcripts.length);
  const svgHeight = Math.max(200, rulerY + 34 + rowCount * rowH + 20);

  const ticks = [0, 0.25, 0.5, 0.75, 1]
    .map((frac) => {
      const x = toX(gStart + frac * (gLen - 1));
      const coord = Math.round(gStart + frac * (gLen - 1));
      return `
        <line x1="${x.toFixed(1)}" y1="${rulerY - 5}" x2="${x.toFixed(1)}" y2="${rulerY + 5}" stroke="#64748b" stroke-width="1.5" />
        <text x="${x.toFixed(1)}" y="${rulerY - 10}" text-anchor="middle" font-size="10" fill="#475569" font-family="Consolas, monospace">${escXml(formatNumber(coord))}</text>
      `;
    })
    .join('');

  let tracksMarkup = '';
  if (detail.transcripts.length === 0) {
    const ty = rulerY + 36;
    tracksMarkup = `
      <text x="${padX}" y="${ty}" font-size="11" font-weight="600" fill="#334155" font-family="Consolas, monospace">${escXml(detail.gene.geneId)} (No child transcript/mRNA records in GFF3 — showing gene span)</text>
      <rect x="${padX}" y="${ty + 12}" width="${drawWidth}" height="18" rx="3" fill="#d9ece1" stroke="#216547" stroke-width="1.5" />
    `;
  } else {
    tracksMarkup = detail.transcripts
      .map((tx, idx) => {
        const y = rulerY + 46 + idx * rowH;
        const txX1 = toX(tx.start);
        const txX2 = Math.max(txX1 + 2, toX(tx.end));

        const exonsSvg = tx.exons
          .map((ex) => {
            const x1 = toX(ex.start);
            const w = Math.max(2, toX(ex.end) - x1);
            return `<rect x="${x1.toFixed(1)}" y="${y - 8}" width="${w.toFixed(1)}" height="16" rx="2" fill="#d9ece1" stroke="#216547" stroke-width="1.5" />`;
          })
          .join('');

        const utrsSvg = tx.utrs
          .map((u) => {
            const x1 = toX(u.start);
            const w = Math.max(2, toX(u.end) - x1);
            return `<rect x="${x1.toFixed(1)}" y="${y - 6}" width="${w.toFixed(1)}" height="12" rx="1.5" fill="#fbbf24" />`;
          })
          .join('');

        const cdsSvg = tx.cds
          .map((c) => {
            const x1 = toX(c.start);
            const w = Math.max(2, toX(c.end) - x1);
            return `<rect x="${x1.toFixed(1)}" y="${y - 11}" width="${w.toFixed(1)}" height="22" rx="2" fill="#1b5e3f" />`;
          })
          .join('');

        return `
          <text x="${padX}" y="${y - 16}" font-size="11" font-weight="600" fill="#0f172a" font-family="Consolas, monospace">${escXml(tx.transcriptId)} (${escXml(tx.strand)}) — ${tx.exons.length} exon(s), ${tx.cds.length} CDS</text>
          <line x1="${txX1.toFixed(1)}" y1="${y}" x2="${txX2.toFixed(1)}" y2="${y}" stroke="#94a3b8" stroke-width="2" />
          ${exonsSvg}
          ${utrsSvg}
          ${cdsSvg}
        `;
      })
      .join('');
  }

  const strandDir = detail.gene.strand === '-' ? "← 3'-5'" : "5'-3' →";
  const subtitle = `${detail.gene.seqId}:${formatNumber(detail.gene.start)}-${formatNumber(detail.gene.end)} (${formatNumber(detail.gene.length)} bp) · Strand ${detail.gene.strand} · ${detail.transcripts.length} transcript(s)`;

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${svgWidth}" height="${svgHeight}" viewBox="0 0 ${svgWidth} ${svgHeight}">
    <rect width="100%" height="100%" fill="#ffffff" />
    <text x="${padX}" y="28" font-size="16" font-weight="700" fill="#14532d" font-family="Segoe UI, Arial, sans-serif">${escXml(detail.gene.geneId)}${detail.gene.geneName && detail.gene.geneName !== detail.gene.geneId ? ` (${escXml(detail.gene.geneName)})` : ''}</text>
    <text x="${padX}" y="46" font-size="11" fill="#475569" font-family="Consolas, monospace">${escXml(subtitle)}</text>

    <g transform="translate(${svgWidth - 365}, 18)" font-family="Segoe UI, Arial, sans-serif" font-size="10" fill="#334155">
      <rect x="0" y="0" width="16" height="10" rx="2" fill="#d9ece1" stroke="#216547" stroke-width="1.2" />
      <text x="20" y="9">Exon</text>
      <rect x="56" y="-1" width="16" height="12" rx="2" fill="#1b5e3f" />
      <text x="76" y="9">CDS</text>
      <rect x="110" y="1" width="16" height="8" rx="1.5" fill="#fbbf24" />
      <text x="130" y="9">UTR</text>
      <line x1="164" y1="5" x2="184" y2="5" stroke="#94a3b8" stroke-width="2" />
      <text x="190" y="9">Intron (${escXml(strandDir)})</text>
    </g>

    <line x1="${padX}" y1="${rulerY}" x2="${svgWidth - padX}" y2="${rulerY}" stroke="#94a3b8" stroke-width="1.5" />
    ${ticks}
    ${tracksMarkup}
  </svg>`;
}

/**
 * Normalize an existing SVG string (e.g. from a SavedGeneStructure snapshot)
 * so it has explicit xmlns and dimensions for Image/Canvas rasterization.
 */
function ensureSvgNamespaces(svgMarkup: string): string {
  let s = svgMarkup.trim();
  if (!s.includes('xmlns=')) {
    s = s.replace('<svg', '<svg xmlns="http://www.w3.org/2000/svg"');
  }
  return s;
}

function utf8ToBase64(str: string): string {
  const bytes = new TextEncoder().encode(str);
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

/**
 * Rasterize any SVG markup onto a white-backed canvas and return base64-encoded JPEG data
 * (without the data:image/jpeg;base64, prefix).
 */
export async function svgStringToJpgBase64(svgMarkup: string, scale = 2): Promise<string> {
  const normalized = ensureSvgNamespaces(svgMarkup);
  // Use data: URL instead of blob: URL so Electron's CSP (img-src 'self' data:) allows loading it
  const dataUrlSvg = `data:image/svg+xml;base64,${utf8ToBase64(normalized)}`;

  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error('Failed to rasterize gene structure SVG.'));
    image.src = dataUrlSvg;
  });

  const w = Math.max(1, Math.round((img.naturalWidth || 920) * scale));
  const h = Math.max(1, Math.round((img.naturalHeight || 220) * scale));

  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D context unavailable.');

  // Crisp white background so transparent SVG areas do not turn black in JPEG
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, w, h);
  ctx.drawImage(img, 0, 0, w, h);

  const dataUrl = canvas.toDataURL('image/jpeg', 0.95);
  return dataUrl.replace(/^data:image\/jpeg;base64,/, '');
}

export function sanitizeStructureFilename(geneId: string): string {
  return `${geneId.replace(/[^a-zA-Z0-9._-]+/g, '_')}_structure.jpg`;
}
