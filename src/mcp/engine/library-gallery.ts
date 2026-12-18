// Design Library gallery — a self-contained HTML "file manager" over the whole
// collection. One page: every project, every design, as a thumbnail card with its
// name/type/size and a click-through to open it in the editor, with live search,
// sort (newest / name / type / project), a grid⇄list view toggle, and — when
// served live — auto-refresh so a newly created design appears on its own.
//
// Two consumers share one HTML builder (buildLibraryPage):
//   • export_library_gallery → writes <projects>/library.html with thumbnails
//     pre-rendered + cached under .library/thumbs/ (a portable, offline snapshot).
//   • the static server's live /library route → renders the SAME page on every
//     request (always current) and points each card at the /__library/thumb
//     endpoint, which renders + caches a thumbnail on demand.
//
// Thumbnails reuse the same SVG→PNG path as render_preview (renderToSVGString +
// resvg), but skip component resolution (fine at thumbnail size) so this module
// never imports engine.ts — no import cycle. Thumbs are CACHED by the design's
// mtime AND the renderer fingerprint: mtime alone answers "has the design
// changed?", which leaves "has the code that draws it changed?" unasked, and a
// renderer fix then never reaches a thumbnail already on disk.

import * as fs from 'fs';
import * as path from 'path';
import { rasterize } from '../../utils/resvg-isolate';
import { FAVICON_LINK } from '../../utils/favicon';
import type { DesignSpec } from '../../schema/types';
import type { ToolResult } from '../types';
import { okResult, errResult, buildContext, pOk, pInfo, readYAML } from './utils';
import { renderToSVGString } from './svg-export';
import { resvgFontOption } from './fonts';
import { collectLibrary, readDesignHeader, type LibraryDesign, type LibraryProject } from './library';
import { loadCollections, allCollections, effectiveCollection, relKey, type CollectionsState } from './library-collections';
import { buildEditorLink } from './editor-link';
import { renderFingerprint } from './render-fingerprint';
import { thumbPrefix } from './thumb-names';
import { LIBRARY_STYLE } from './library-page-style';
import { LIBRARY_SCRIPT, LIBRARY_HEAD_SCRIPT } from './library-page-script';
import { ASSET_STYLE, ASSET_SCRIPT, ASSET_ASSETS, assetDrawerMarkup } from './library-assets';
import { resolveImageAssets } from './asset-resolve';
import { specAt, animationDuration } from '../../export/gif-frames';
import { cullFrame } from '../../export/frame-cull';
import { sourceOptions } from '../../renderer/resolve-source';

const DOTS = '<svg width="14" height="14" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true"><circle cx="3" cy="8" r="1.4"/><circle cx="8" cy="8" r="1.4"/><circle cx="13" cy="8" r="1.4"/></svg>';
const GRID_ICON = '<svg width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true"><rect x="2" y="2" width="5" height="5" rx="1"/><rect x="9" y="2" width="5" height="5" rx="1"/><rect x="2" y="9" width="5" height="5" rx="1"/><rect x="9" y="9" width="5" height="5" rx="1"/></svg>';
const LIST_ICON = '<svg width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true"><path d="M2 4h12M2 8h12M2 12h12"/></svg>';
const esc = (s: string): string => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!));

/** Where a moving piece is thumbnailed: late enough that the opening has
 *  settled (t=0 is often an empty fade-in), early enough to be the first scene. */
export const THUMB_MOTION_MS = 2500;

/** The still a thumbnail draws: page one, and for a moving piece the frame at
 *  THUMB_MOTION_MS — unposed, every scene of a timeline paints at once. */
export function thumbSpec(spec: DesignSpec): DesignSpec {
  const flat = (s: DesignSpec): DesignSpec =>
    s.pages?.length ? ({ ...s, layers: s.pages[0]?.layers ?? [], pages: undefined } as DesignSpec) : s;
  const layers = spec.pages?.[0]?.layers ?? spec.layers ?? [];
  try {
    const ms = animationDuration(layers, sourceOptions(spec, spec.pages?.[0]));
    if (ms > 0) return cullFrame(flat(specAt(spec, 0, Math.min(ms, THUMB_MOTION_MS))));
  } catch { /* an unposeable timeline still gets the plain render */ }
  return flat(spec);
}

/** Render a design's first page to a small PNG, or null if it can't render. */
export function renderThumb(designPath: string): Buffer | null {
  try {
    const renderSpec = thumbSpec(readYAML<DesignSpec>(designPath));
    // Project-relative images (assets/photo.png, library:…) embed as data URIs,
    // as render_preview does — unresolved they draw as empty frames.
    resolveImageAssets(renderSpec, designPath, path.dirname(path.dirname(designPath)));
    const svg = renderToSVGString(renderSpec, undefined, undefined, undefined);
    return rasterize({ svg, opts: { fitTo: { mode: 'width', value: 360 }, background: '#ffffff', font: resvgFontOption() } }).png;
  } catch { return null; }
}

/**
 * Cache filename for a design's thumbnail: `project__file.<renderer>.png`.
 *
 * The renderer fingerprint is IN THE NAME because a thumbnail is rendered
 * output, and both caches that hold one — the gallery export's directory and
 * the live /__library/thumb endpoint — validate it against the DESIGN's mtime.
 * Neither mtime moves when the rendering CODE changes, so a renderer fix would
 * never reach a thumbnail already on disk. Keying by name makes the miss
 * automatic and per-file, which a directory-wide stale flag could not do: the
 * export caps how many it renders per call, so a flag cleared mid-build would
 * strand the rest at the old renderer for good.
 */
export function thumbFileName(designPath: string): string {
  return `${thumbPrefix(designPath)}${thumbFingerprint()}.png`;
}

/** Bump when what a thumbnail SHOWS changes outside the fingerprinted render
 *  dirs (thumbSpec's frame choice, asset resolution): r2 = posed motion frame
 *  + project assets. */
export const THUMB_REV = 'r2';

/** Renderer fingerprint + thumbnail revision — the cache key for a thumb. */
export function thumbFingerprint(): string {
  return `${renderFingerprint()}${THUMB_REV}`;
}

/** Drop this design's thumbnails from earlier renderer generations. Best
 *  effort: a leftover thumb costs disk, never correctness — it can no longer
 *  be served, because nothing asks for that name any more. */
export function pruneStaleThumbs(thumbsDir: string, designPath: string): void {
  const keep = thumbFileName(designPath);
  const pre = thumbPrefix(designPath);
  try {
    for (const f of fs.readdirSync(thumbsDir)) {
      if (f !== keep && f.startsWith(pre) && f.endsWith('.png')) fs.rmSync(path.join(thumbsDir, f), { force: true });
    }
  } catch { /* nothing to prune, or an unreadable dir — the render still stands */ }
}

/** Ensure a cached thumbnail file exists for a design; return its relative href or null. */
function thumbForFile(d: LibraryDesign, thumbsDir: string, relBase: string, budget: { left: number }): string | null {
  const file = thumbFileName(d.design_path);
  const abs = path.join(thumbsDir, file);
  const rel = `${relBase}/${file}`;
  try {
    const dMtime = fs.statSync(d.design_path).mtimeMs;
    if (fs.existsSync(abs) && fs.statSync(abs).mtimeMs >= dMtime) return rel; // cache hit
  } catch { /* fall through to render */ }
  if (budget.left <= 0) return null;                        // per-call render cap reached
  const png = renderThumb(d.design_path);
  budget.left--;
  if (!png) return null;
  try { fs.mkdirSync(thumbsDir, { recursive: true }); fs.writeFileSync(abs, png); } catch { return null; }
  pruneStaleThumbs(thumbsDir, d.design_path);
  return rel;
}

function card(d: LibraryDesign, project: string, href: string | null, key: string, col: string): string {
  const dims = d.width && d.height ? `${d.width}×${d.height}` : '';
  const pages = d.pages && d.pages > 1 ? ` · ${d.pages}p` : '';
  const link = d.open_url ?? '#';
  // Extreme aspect ratios (a healed scroll-poster, a wide banner) letterbox
  // into an unreadable sliver inside the square thumb — crop from the start
  // edge instead so the card shows real content.
  const ratio = d.width && d.height ? d.height / d.width : 1;
  const aspectCls = ratio > 1.65 ? ' tall' : ratio < 0.6 ? ' wide' : '';
  const thumb = href
    ? `<img loading="lazy" src="${esc(href)}" alt="" onload="this.parentNode.classList.remove('loading')" onerror="window.__thumbRetry?__thumbRetry(this):this.closest('.card').classList.add('noimg')">`
    : `<div class="ph">${esc(d.type)}</div>`;
  return `<div class="card${aspectCls}" data-name="${esc((d.name + ' ' + d.type + ' ' + project).toLowerCase())}" data-nm="${esc(d.name.toLowerCase())}" data-type="${esc(d.type.toLowerCase())}" data-proj="${esc(project.toLowerCase())}" data-mod="${esc(d.modified)}" data-col="${esc(col)}" data-key="${esc(key)}">
    <a class="open" href="${esc(link)}" target="_blank" rel="noopener">
      <div class="thumb${href ? ' loading' : ''}">${thumb}</div>
      <div class="meta"><span class="nm" title="${esc(d.name)}">${esc(d.name)}</span><span class="sub">${esc(d.type)}${dims ? ` · ${dims}` : ''}${pages}</span><span class="proj">${esc(project)}</span><span class="when">${esc(d.modified.slice(0, 10))}</span></div>
    </a>
    <button class="ops-t" type="button" title="More" aria-label="More actions" aria-haspopup="menu"></button>
  </div>`;
}

/**
 * The card ⋯ menu, ONE for the page, filled for whichever card opened it.
 * Each card used to carry its own hidden copy — ~20 elements × 360 cards was
 * most of the page's 9,700 nodes, 6 s of a phone's load (profiled 2026-12-18).
 */
function cardMenu(cols: string[]): string {
  const opts = cols.filter((c, i, a) => a.indexOf(c) === i).map(c => `<option value="${esc(c)}">${esc(c)}</option>`).join('')
    + `<option value="__new__">+ New collection…</option>`;
  return `<div class="ops pop" id="cardops" role="menu" hidden>
  <a class="mi" id="cardopen" href="#" target="_blank" rel="noopener">Open in editor</a>
  <button type="button" data-op="rename">Rename…</button>
  <button type="button" data-op="move">Move to folder…</button>
  <label>Collection<select class="mv" id="cardcol" aria-label="Collection">${opts}</select></label>
  <hr><button type="button" class="danger" data-op="delete">Delete</button>
</div>`;
}

/** Render ONE card for a design at `designPath` (cheap header read). Used by the
 *  live SSE hub to push a just-created design's card to open /library tabs. */
export function renderCardForDesign(opts: {
  root: string; designPath: string; collState: CollectionsState; cols: string[];
  thumbHref: (key: string) => string;
}): { key: string; html: string } | null {
  let mtime = 0;
  try { mtime = fs.statSync(opts.designPath).mtimeMs; } catch { return null; }
  const h = readDesignHeader(opts.designPath);
  const project = path.basename(path.dirname(path.dirname(opts.designPath)));
  const d: LibraryDesign = {
    name: h.name ?? path.basename(opts.designPath).replace(/\.design\.yaml$/, ''),
    type: h.type ?? 'poster', design_path: opts.designPath,
    width: h.width, height: h.height, pages: h.pages,
    modified: new Date(mtime).toISOString(),
    open_url: buildEditorLink(opts.designPath).open_url,
  };
  const key = relKey(opts.root, opts.designPath);
  return { key, html: card(d, project, opts.thumbHref(key), key, effectiveCollection(key, project, opts.collState)) };
}

/** Build the full Library page HTML. `thumbHref` resolves each card's preview src
 *  (a cached-file path for the export, or the live /__library/thumb endpoint). */
export function buildLibraryPage(opts: {
  projects: LibraryProject[];
  totalProjects: number;
  totalDesigns: number;
  root: string;
  cols: string[];
  collState: CollectionsState;
  thumbHref: (d: LibraryDesign, key: string, project: string) => string | null;
  filtered?: boolean;
  live?: boolean;
  gridOnly?: boolean;
}): string {
  // One flat, dense grid of every design — newest first, project shown per card.
  const flat: { d: LibraryDesign; project: string }[] = [];
  for (const p of opts.projects) for (const d of p.designs) flat.push({ d, project: p.name });
  flat.sort((a, b) => b.d.modified.localeCompare(a.d.modified));
  const cards = flat.map(({ d, project }) => {
    const key = relKey(opts.root, d.design_path);
    return card(d, project, opts.thumbHref(d, key, project), key, effectiveCollection(key, project, opts.collState));
  }).join('\n');
  // Partial: just the card markup, for the SSE client's on-reconnect grid swap.
  if (opts.gridOnly) return cards;
  const types = [...new Set(flat.map(x => x.d.type.toLowerCase()))].filter(Boolean).sort();
  const chips = `<span class="chip on" data-t="">All</span>` + types.map(t => `<span class="chip" data-t="${esc(t)}">${esc(t)}</span>`).join('');
  const sel = (label: string, id: string, inner: string): string =>
    `<label class="sel">${label}<select id="${id}" aria-label="${label}">${inner}</select></label>`;
  const folderList = opts.projects.map(p => ({ name: p.name, n: p.design_count })).sort((a, b) => a.name.localeCompare(b.name));
  const folderOpts = `<option value="">All</option>`
    + folderList.map(f => `<option value="${esc(f.name)}">${esc(f.name)} (${f.n})</option>`).join('');
  const colOpts = `<option value="">All</option>` + opts.cols.map(c => `<option value="${esc(c)}">${esc(c)}</option>`).join('');
  const sortOpts = ([['newest', 'Newest'], ['name', 'Name'], ['type', 'Type'], ['project', 'Folder']] as const)
    .map(([v, l]) => `<option value="${v}" data-s="${v}">${l}</option>`).join('');
  const ctl = `<div class="ctl">${sel('Folder', 'folderf', folderOpts)}`
    + `<button id="foldermenu" class="btn icon" type="button" title="Folder actions" aria-label="Folder actions" aria-haspopup="menu">${DOTS}</button>`
    + `<div class="pop" id="folderpop" role="menu" hidden><button id="newfolder" type="button">New folder…</button>`
    + `<button id="renfolder" type="button" hidden>Rename folder…</button><button id="delfolder" type="button" class="danger" hidden>Delete folder</button></div>`
    + sel('Collection', 'colf', colOpts) + sel('Sort', 'sortf', sortOpts)
    + `<span class="viewt"><button class="viewb" data-v="grid" type="button" title="Grid view" aria-label="Grid view">${GRID_ICON}</button>`
    + `<button class="viewb" data-v="list" type="button" title="List view" aria-label="List view">${LIST_ICON}</button></span></div>`;
  const live = opts.live ? `<script>window.__libLive=true;</script>` : '';
  const liveBadge = opts.live ? `<span class="live-dot" id="livedot" title="Live"></span>` : '';
  const search = `<div class="search"><svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true"><circle cx="7" cy="7" r="4.5"/><path d="m10.5 10.5 3 3"/></svg><input id="q" type="search" placeholder="Search designs and folders" autocomplete="off"></div>`;
  return `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Folio — Design Library</title>${FAVICON_LINK}<script>try{var m=localStorage.getItem('folio-lib-theme');if(m)document.documentElement.dataset.theme=m;}catch(e){}${LIBRARY_HEAD_SCRIPT}</script><style>${LIBRARY_STYLE}${ASSET_STYLE}</style>${ASSET_ASSETS}</head>
<body><header><div class="top"><div class="ttl"><h1>Design Library</h1><span class="stat">${opts.totalDesigns} designs<span class="sf"> · ${opts.totalProjects} folders</span>${opts.filtered ? ' · filtered' : ''}${liveBadge}</span></div>${search}<div class="acts"><button id="assetsbtn" class="btn" type="button" title="Upload and manage images and fonts">Assets</button><button id="theme" class="btn icon" type="button" title="Toggle light / dark" aria-label="Toggle light / dark">◐</button></div></div>
<div class="bar2"><div class="types" role="tablist" aria-label="Type">${chips}</div>${ctl}</div></header>
<div class="grid">${cards}</div>
<div id="empty" class="empty">No designs match your search.</div>
${cardMenu(opts.cols)}
${assetDrawerMarkup(opts.projects)}
${live}<script>${LIBRARY_SCRIPT}</script><script>${ASSET_SCRIPT}</script></body></html>`;
}

export function exportLibraryGallery(args: { output_path?: string; max_thumbnails?: number; search?: string; type?: string }): ToolResult {
  const op = 'export_library_gallery';
  const root = process.env['FOLIO_PROJECTS_DIR'];
  if (!root || !fs.existsSync(root)) return errResult(op, 'No projects directory found', 'FOLIO_PROJECTS_DIR is not set, or the path does not exist.');

  const { projects, totalProjects, totalDesigns } = collectLibrary({ search: args.search, type: args.type, sort: 'modified', includeLinks: true });
  const collState = loadCollections(root);
  const cols = allCollections(collState);
  const outPath = args.output_path ? path.resolve(args.output_path) : path.join(root, 'library.html');
  const thumbsDir = path.join(path.dirname(outPath), '.library', 'thumbs');
  const relBase = '.library/thumbs';
  const budget = { left: Math.max(0, Math.min(args.max_thumbnails ?? 120, 600)) };

  const html = buildLibraryPage({
    projects, totalProjects, totalDesigns, root, cols, collState,
    thumbHref: d => thumbForFile(d, thumbsDir, relBase, budget),
    filtered: !!(args.search || args.type), live: false,
  });

  try { fs.writeFileSync(outPath, html); } catch (err) { return errResult(op, `Could not write gallery: ${(err as Error).message}`, 'Check output_path is writable.'); }
  const rendered = (args.max_thumbnails ?? 120) - budget.left;
  const progress = [
    pOk(`Wrote gallery for ${totalProjects} project(s) · ${totalDesigns} design(s)`, outPath),
    pInfo(`Rendered ${rendered} new thumbnail(s)`, budget.left <= 0 ? 'thumbnail cap reached — re-run to fill the rest (cached)' : 'cached by design mtime + renderer'),
  ];
  const context = buildContext(op, `Design Library gallery → ${outPath}`, [{ type: 'gallery', path: outPath, role: 'created' }]);
  return okResult(op, { gallery_path: outPath, total_projects: totalProjects, total_designs: totalDesigns, thumbnails_rendered: rendered, progress, context });
}
