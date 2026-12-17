import type { DataSource } from '../schema/types';

// Editor-only preview data context.
//
// Interactive report widgets (interactive_chart / interactive_table) bind to a
// `data_ref` that names a dataset in `report.data.sources`. In the EXPORTED
// HTML those datasets are loaded + drawn by the Chart.js/Tabulator runtime; in
// the studio canvas there is no runtime, so the renderers need a way to reach
// the inline rows declared in the design itself to draw a real preview.
//
// canvas.ts populates this before each render pass (scoped to the active
// design); the renderers read it at draw time. Only `inline` sources carry
// rows at design time — external (csv/api/…) sources resolve to [] and the
// renderers fall back to a representative sample so the shape is still visible.

let sources = new Map<string, Record<string, unknown>[]>();
let accent = '#6c5ce7';

export function setPreviewContext(opts: { sources?: DataSource[]; accent?: string }): void {
  sources = new Map();
  if (opts.sources) {
    for (const s of opts.sources) {
      if (Array.isArray(s.rows)) sources.set(s.id, s.rows);
    }
  }
  accent = opts.accent && opts.accent.trim() ? opts.accent : '#6c5ce7';
}

export function clearPreviewContext(): void {
  sources = new Map();
  accent = '#6c5ce7';
}

/** Resolve a widget data_ref ("ds" or "$data.ds") to its inline rows, or [] if unavailable. */
export function getPreviewRows(dataRef?: string): Record<string, unknown>[] {
  if (!dataRef) return [];
  const id = dataRef.startsWith('$data.') ? dataRef.slice(6) : dataRef;
  return sources.get(id) ?? [];
}

export function getPreviewAccent(): string {
  return accent;
}

// ── Editor asset-URL resolution ───────────────────────────────
// A design saved on the server references images as project-relative paths
// (src:"assets/images/x.jpg"). In the BROWSER those must fetch through the
// authenticated /__project_files/<project>/… mount — a bare relative URL
// resolves against the SPA origin and gets HTML back (broken image). The
// editor app installs a resolver once it knows which project the open design
// belongs to; server-side rendering never sets one (exports embed data: URIs
// via engine/asset-resolve.ts instead).

let assetUrlResolver: ((src: string) => string) | null = null;

export function setAssetUrlResolver(fn: ((src: string) => string) | null): void {
  assetUrlResolver = fn;
}

/** Map a project-relative image src to a fetchable URL (editor only). */
export function resolveAssetUrl(src: string): string {
  if (!assetUrlResolver || !src) return src;
  if (/^(data:|blob:|https?:|\/\/|\/|#)/i.test(src)) return src;
  return assetUrlResolver(src);
}

// ── Who rasterizes the SVG ────────────────────────────────────
// Some effects have two forms with opposite costs. A soft rect shadow drawn as
// gradients + corner images (rect-shadow.ts) is 10× cheaper than a blur filter
// in resvg, but Chrome blurs on Skia almost for free and pays ~35 ms a page to
// decode the corner images (measured 2026-12-17, Pixel 7 ×4). A real browser
// paints its own SVG; anywhere else (the server's DOM shim, tests) the SVG goes
// to resvg.

let rasterOverride: boolean | null = null;

/** Force the answer of rasterizedByResvg (tests); null restores detection. */
export function setResvgRaster(on: boolean | null): void {
  rasterOverride = on;
}

/** True when this SVG will be drawn by resvg rather than painted by a browser. */
export function rasterizedByResvg(): boolean {
  if (rasterOverride !== null) return rasterOverride;
  const ua = typeof navigator === 'undefined' ? '' : String(navigator.userAgent ?? '');
  return !/Mozilla/.test(ua) || /jsdom/i.test(ua);
}
