// The static `table` layer: rules, fills and one line of text per cell, as plain
// SVG — so a spreadsheet on a slide draws the same in resvg, the browser and the
// PDF, instead of a model hand-placing forty text layers and a dozen lines.
//
// Geometry is pure (tableGeometry) and drawn by renderTable. Rows share the box
// height evenly; `columns` are relative widths; `sheet` adds the spreadsheet
// chrome — an A/B/C strip on top and a 1/2/3 gutter on the left.
import type { TableLayer, TableCellStyle, TextStyle } from '../schema/types';
import { createSVGElement } from './svg-utils';
import { applyCommonAttributes } from './layer-renderers-shared';
import { cssFontFamily } from './css-font-family';
import { measureRun } from './rich-text';

export interface TableGeometry {
  /** Column left edges (data columns, after any gutter) and widths. */
  colX: number[]; colW: number[];
  /** Row top edges (data rows, after any letter strip) and the shared row height. */
  rowY: number[]; rowH: number;
  /** Spreadsheet chrome sizes (0 without `sheet`). */
  gutter: number; strip: number;
}

/** A, B … Z, AA, AB … */
export function columnLetter(i: number): string {
  let s = '', n = i + 1;
  while (n > 0) { const r = (n - 1) % 26; s = String.fromCharCode(65 + r) + s; n = Math.floor((n - 1) / 26); }
  return s;
}

export function tableGeometry(l: TableLayer): TableGeometry {
  const x = l.x ?? 0, y = l.y ?? 0;
  const w = typeof l.width === 'number' ? l.width : 600, h = typeof l.height === 'number' ? l.height : 300;
  const nCols = Math.max(1, ...l.rows.map(r => r.length));
  const fs = l.style?.font_size ?? 18;
  const nRows = Math.max(1, l.rows.length) + (l.sheet ? 1 : 0);
  const rowH = h / nRows;
  const gutter = l.sheet ? Math.max(fs * 2.2, 36) : 0;
  const strip = l.sheet ? rowH : 0;
  const rel = Array.from({ length: nCols }, (_, i) => Math.max(0, l.columns?.[i] ?? 1));
  const sum = rel.reduce((a, b) => a + b, 0) || nCols;
  const colW = rel.map(r => ((w - gutter) * r) / sum);
  const colX: number[] = [];
  colW.reduce((at, cw) => { colX.push(at); return at + cw; }, x + gutter);
  const rowY = l.rows.map((_, i) => y + strip + i * rowH);
  return { colX, colW, rowY, rowH, gutter, strip };
}

/** The value cut to fit `room` px, with an ellipsis when it had to be cut. */
export function fitCell(text: string, room: number, style: TextStyle): string {
  const m = (s: string): number => measureRun(s, { text: s }, style);
  if (m(text) <= room) return text;
  const chars = [...text];
  let lo = 0, hi = chars.length;
  while (lo < hi) { const mid = Math.ceil((lo + hi) / 2); if (m(chars.slice(0, mid).join('') + '…') <= room) lo = mid; else hi = mid - 1; }
  return lo ? chars.slice(0, lo).join('').trimEnd() + '…' : '';
}

const isNumeric = (v: unknown): boolean => typeof v === 'number' || (typeof v === 'string' && /^[\s$€£¥+−-]*[\d.,]+\s*[%kKmMbB]?$/.test(v));

function cellText(g: SVGGElement, value: string, at: { x: number; y: number; w: number; h: number }, align: 'left' | 'center' | 'right', style: TextStyle, own: TableCellStyle | undefined, pad: number): void {
  const fs = style.font_size ?? 18;
  const shown = fitCell(value, Math.max(0, at.w - pad * 2), { ...style, ...(own?.bold ? { font_weight: 700 } : {}) });
  if (!shown) return;
  const tx = align === 'right' ? at.x + at.w - pad : align === 'center' ? at.x + at.w / 2 : at.x + pad;
  const t = createSVGElement('text', {
    x: tx, y: at.y + at.h / 2 + fs * 0.35, 'font-size': fs,
    'font-family': cssFontFamily(style.font_family ?? 'Inter, sans-serif'),
    'text-anchor': align === 'right' ? 'end' : align === 'center' ? 'middle' : 'start',
    fill: own?.color ?? (typeof style.color === 'string' ? style.color : '#151412'),
    'font-weight': own?.bold ? 700 : style.font_weight,
    'font-style': own?.italic ? 'italic' : style.font_style,
    'text-decoration': own?.strike ? 'line-through' : undefined,
  });
  t.textContent = shown;
  g.appendChild(t);
}

export function renderTable(l: TableLayer): SVGElement {
  const g = createSVGElement('g', {});
  const geo = tableGeometry(l);
  const style: TextStyle = { font_size: 18, ...l.style };
  const fs = style.font_size ?? 18;
  const pad = l.pad ?? fs * 0.6;
  const ink = typeof style.color === 'string' ? style.color : '#151412';
  const grid = l.grid ?? ink;
  const gridOpacity = l.grid ? 1 : 0.15;
  const header = l.header !== false;
  const x0 = l.x ?? 0, y0 = l.y ?? 0;
  const right = (geo.colX.at(-1) ?? x0) + (geo.colW.at(-1) ?? 0);
  const bottom = y0 + geo.strip + l.rows.length * geo.rowH;
  const rect = (x: number, y: number, w: number, h: number, fill: string): void => { g.appendChild(createSVGElement('rect', { x, y, width: w, height: h, fill })); };

  if (l.fill) rect(x0, y0, right - x0, bottom - y0, l.fill);
  l.rows.forEach((_, r) => {
    const y = geo.rowY[r] ?? 0;
    if (header && r === 0 && l.header_fill) rect(x0 + geo.gutter, y, right - x0 - geo.gutter, geo.rowH, l.header_fill);
    else if (l.zebra && (r - (header ? 1 : 0)) % 2 === 1) rect(x0 + geo.gutter, y, right - x0 - geo.gutter, geo.rowH, l.zebra);
  });
  for (const [addr, own] of Object.entries(l.cells ?? {})) {
    const at = parseA1(addr);
    if (!at || !own.fill) continue;
    const x = geo.colX[at.col], w = geo.colW[at.col], y = geo.rowY[at.row];
    if (x !== undefined && w !== undefined && y !== undefined) rect(x, y, w, geo.rowH, own.fill);
  }

  // Rules: every row and column edge, the outer frame included.
  const rules: string[] = [];
  for (let r = 0; r <= l.rows.length + (l.sheet ? 1 : 0); r++) { const y = y0 + r * geo.rowH; rules.push(`M${x0} ${y}H${right}`); }
  [x0, ...geo.colX, right].forEach((x, i, all) => { if (i === 0 || x !== all[i - 1]) rules.push(`M${x} ${y0}V${bottom}`); });
  g.appendChild(createSVGElement('path', { d: rules.join(''), fill: 'none', stroke: grid, 'stroke-opacity': gridOpacity, 'stroke-width': 1 }));

  if (l.sheet) {
    const chrome: TextStyle = { ...style, font_size: fs * 0.8, font_weight: 400, color: ink };
    const cg = createSVGElement('g', { opacity: 0.55 });
    geo.colX.forEach((x, c) => cellText(cg, columnLetter(c), { x, y: y0, w: geo.colW[c] ?? 0, h: geo.rowH }, 'center', chrome, undefined, pad));
    l.rows.forEach((_, r) => cellText(cg, String(r + 1), { x: x0, y: geo.rowY[r] ?? 0, w: geo.gutter, h: geo.rowH }, 'center', chrome, undefined, 2));
    g.appendChild(cg);
  }

  l.rows.forEach((row, r) => {
    const isHead = header && r === 0;
    row.forEach((v, c) => {
      if (v === null || v === undefined || v === '') return;
      const own = l.cells?.[`${columnLetter(c)}${r + 1}`];
      const align = l.align?.[c] ?? (!isHead && isNumeric(v) ? 'right' : 'left');
      const s: TextStyle = isHead ? { ...style, font_weight: style.font_weight && style.font_weight > 600 ? style.font_weight : 600, ...(l.header_color ? { color: l.header_color } : {}) } : style;
      cellText(g, String(v), { x: geo.colX[c] ?? 0, y: geo.rowY[r] ?? 0, w: geo.colW[c] ?? 0, h: geo.rowH }, align, s, own, pad);
    });
  });

  applyCommonAttributes(g, l);
  return g;
}

/** "B3" → column 1, row 2 (0-based). */
export function parseA1(addr: string): { col: number; row: number } | null {
  const m = /^([A-Za-z]+)(\d+)$/.exec(addr.trim());
  if (!m?.[1] || !m[2]) return null;
  const col = [...m[1].toUpperCase()].reduce((n, ch) => n * 26 + (ch.charCodeAt(0) - 64), 0) - 1;
  const row = Number(m[2]) - 1;
  return row >= 0 ? { col, row } : null;
}
