/**
 * The page a phone is opening, drawn on the server and sent inside the HTML.
 *
 * A phone's editor needs ~2 s (4× CPU) to load its code, parse the design and
 * lay the canvas out; until then the screen was blank. The server renders the
 * first page the way the canvas will — same renderer, theme, asset URLs and
 * browser-mode effects — and static-server inlines it where the canvas will
 * sit, so the full-resolution page shows with the HTML itself. The canvas
 * removes it on its first draw (dropInstantPreview), the same frame it paints.
 */
import * as fs from 'fs';
import * as path from 'path';
import { parseDesign } from '../schema/parser';
import { BUILTIN_THEMES } from '../themes/builtin';
import type { ThemeSpec } from '../schema/types';
import { renderEntry } from '../renderer/render-entry';
import { invalidateCache } from '../renderer/renderer';
import { setAssetUrlResolver, setPreviewContext, setResvgRaster } from '../renderer/render-context';
import { ensureDOM, serializeSVGElement } from '../mcp/engine/svg-export';
import { thumbFingerprint } from '../mcp/engine/library-gallery';
import { assetUrl } from './asset-url';
import { prerenderFonts } from './server-prerender-fonts';

/** The canvas area on a phone: below the header, above the page strip + dock (measured). */
export const PHONE_TOP = 40;
export const PHONE_BOTTOM_PAGED = 193;
export const PHONE_BOTTOM_SINGLE = 105;
/** Inlined SVG larger than this (data-URI images in the YAML) is not worth the HTML weight. */
const MAX_SVG_BYTES = 1_500_000;

interface Drawn { svg: string; width: number; height: number; paged: boolean }

export interface Prerendered { block: string; preload: string[] }
const NONE: Prerendered = { block: '', preload: [] };
const cache = new Map<string, { stamp: string; out: Prerendered }>();

/** Page 1 as the canvas draws it, or null (style-pack refs load client-side; render failed). */
export function renderFirstPage(abs: string, project: string): Drawn | null {
  const spec = parseDesign(fs.readFileSync(abs, 'utf8'));
  if (spec.palette?.ref || spec.type_pack?.ref || spec.effects_pack?.ref) return null;
  // The theme exactly as EditorApp.loadDesign resolves it.
  const t = spec.theme as { ref?: string; colors?: unknown } | undefined;
  const theme = t?.ref && BUILTIN_THEMES[t.ref] ? BUILTIN_THEMES[t.ref] : (t && 'colors' in t ? (t as ThemeSpec) : undefined);
  const paged = (spec.pages?.length ?? 0) > 0;
  const report = spec.report;
  const cw = (typeof report?.max_width === 'number' ? report.max_width : 0) || spec.document.width || 1200;
  ensureDOM();
  setResvgRaster(false); // painted by a browser: Chrome's blur, not resvg's 9-patch
  setAssetUrlResolver(src => assetUrl(project, src));
  setPreviewContext({ sources: report?.data?.sources, accent: report?.accent });
  invalidateCache();
  try {
    const r = renderEntry(spec, { theme, pageIndex: paged ? 0 : undefined, containerWidth: cw, showGrid: false });
    if (!r.svg.getAttribute('viewBox')) r.svg.setAttribute('viewBox', `0 0 ${r.width} ${r.height}`);
    r.svg.setAttribute('width', '100%');
    r.svg.setAttribute('height', '100%');
    return { svg: serializeSVGElement(r.svg), width: r.width, height: r.height, paged };
  } finally {
    setResvgRaster(null);
    setAssetUrlResolver(null);
    setPreviewContext({});
    invalidateCache();
  }
}

/** Ids prefixed so the page's defs never answer the canvas's url(#…) while both are in the document. */
export function prefixIds(svg: string): string {
  return svg.replace(/\bid="/g, 'id="pv-').replace(/url\(#/g, 'url(#pv-').replace(/href="#/g, 'href="#pv-');
}

/** The canvas's own fit (canvas-base fitToScreen: pad = clamp(16, 6%, 80) × 2 per axis, zoom ≤ 1), in CSS. */
export function fitWidthCss(w: number, h: number, top: number, bottom: number): string {
  // The canvas container sits 1px inside the area on every side (its border).
  const bh = `(100dvh - ${top + bottom + 2}px)`;
  const availW = 'calc((100vw - 2px) - 2 * clamp(16px, (100vw - 2px) * 0.06, 80px))';
  const availH = `calc((${bh} - 2 * clamp(16px, ${bh} * 0.06, 80px)) * ${(w / h).toFixed(6)})`;
  return `min(${availW}, ${availH}, ${w}px)`;
}

/** The #folio-instant block and the fonts to preload, or empty — cached per design mtime and renderer. */
export function prerenderBlock(projectsDir: string, rel: string): Prerendered {
  const project = rel.split('/')[0] ?? '';
  const abs = path.resolve(projectsDir, rel);
  if (!project || !abs.startsWith(path.resolve(projectsDir) + path.sep)) return NONE;
  let stamp = '';
  try { stamp = `${fs.statSync(abs).mtimeMs}|${thumbFingerprint()}`; } catch { return NONE; }
  const hit = cache.get(abs);
  if (hit?.stamp === stamp) return hit.out;
  let out = NONE;
  try {
    const d = renderFirstPage(abs, project);
    if (d && d.svg.length <= MAX_SVG_BYTES) {
      const bottom = d.paged ? PHONE_BOTTOM_PAGED : PHONE_BOTTOM_SINGLE;
      const fonts = prerenderFonts(d.svg, project, path.join(projectsDir, project));
      const block = `<div id="folio-instant" style="position:fixed;left:1px;right:1px;top:${PHONE_TOP + 1}px;bottom:${bottom + 1}px;display:flex;align-items:center;justify-content:center;pointer-events:none;z-index:50">`
        + `<style>@media (min-width:768px){#folio-instant{display:none}}#folio-instant svg{text-rendering:geometricPrecision}${fonts.css}</style>`
        + `<div style="width:${fitWidthCss(d.width, d.height, PHONE_TOP, bottom)};aspect-ratio:${d.width}/${d.height};overflow:hidden">${prefixIds(d.svg)}</div></div>`;
      out = { block, preload: fonts.preload };
    }
  } catch { out = NONE; /* the thumbnail preview in index.html still covers the open */ }
  if (cache.size >= 20) cache.delete(cache.keys().next().value as string);
  cache.set(abs, { stamp, out });
  return out;
}

/**
 * A design as the editor's state holds it, in JSON (?as=json on the project mount).
 * The editor's open needs no YAML parser then — js-yaml was the largest JS cost of
 * a phone's start — and JSON.parse is a fraction of a YAML parse. Same parseDesign
 * the editor runs, so the object is the one it would have made. null: not parseable.
 */
export function designJson(abs: string): string | null {
  try { return JSON.stringify(parseDesign(fs.readFileSync(abs, 'utf8'))); } catch { return null; }
}
