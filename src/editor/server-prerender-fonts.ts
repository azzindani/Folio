/**
 * @font-face rules for the faces a pre-rendered page draws (server-prerender.ts).
 *
 * The inlined page shows before the app has registered any font, so it carries
 * its own declarations — at the very URLs the app registers later
 * (font-loader.ts: /__fonts/<file> for bundled faces, the project mount plus a
 * content hash for project/library fonts), so the app's faces are cache hits,
 * never a second download. Declared, not loaded: the browser fetches only the
 * weights the page's text uses.
 */
import { collectAssets } from '../mcp/engine/assets';
import { collectLibraryAssets } from '../mcp/engine/asset-library';
import { fontFamilyFromFilename, fontWeightFromFilename, fontStyleFromFilename, isFontFile, squashFamily } from '../utils/font-name';
import { bundledFaces } from './server-fonts';
import { assetUrl } from './asset-url';

/** Every family the SVG names, keyed by squashed form → the spelling the SVG uses. */
export function svgFamilies(svg: string): Map<string, string> {
  const out = new Map<string, string>();
  const lists = [...svg.matchAll(/font-family="([^"]*)"/g), ...svg.matchAll(/font-family:\s*([^;"}]+)/g)].map(m => m[1] ?? '');
  for (const list of lists) {
    for (const raw of list.replace(/&quot;/g, '"').replace(/&#39;/g, "'").split(',')) {
      const name = raw.trim().replace(/^['"]|['"]$/g, '');
      if (name && !out.has(squashFamily(name))) out.set(squashFamily(name), name);
    }
  }
  return out;
}

const face = (family: string, url: string, weight: string | number, style: string): string =>
  `@font-face{font-family:"${family.replace(/"/g, '')}";src:url("${url}");font-weight:${weight};font-style:${style};font-display:block}`;

interface Face { family: string; url: string; weight: number; style: string }
export interface PrerenderFonts { css: string; preload: string[] }

/** Every (family, weight, style) the SVG's text draws — a tspan inherits what it does not set. */
export function usedFaces(svg: string): Array<{ key: string; weight: number; style: string }> {
  const out = new Map<string, { key: string; weight: number; style: string }>();
  let base = { fam: '', weight: 400, style: 'normal' };
  for (const m of svg.matchAll(/<(text|tspan)\b([^>]*)>/g)) {
    const attrs = m[2] ?? '';
    const pick = (name: string): string | undefined => (attrs.match(new RegExp(`\\b${name}="([^"]*)"`)) ?? attrs.match(new RegExp(`${name}:\\s*([^;"]+)`)))?.[1];
    const famRaw = pick('font-family');
    const fam = famRaw ? (famRaw.replace(/&quot;/g, '"').split(',')[0] ?? '').trim().replace(/^['"]|['"]$/g, '') : undefined;
    const w = pick('font-weight'), st = pick('font-style');
    const cur = {
      fam: fam ?? base.fam,
      weight: w === 'bold' ? 700 : w === 'normal' ? 400 : Number(w) || (m[1] === 'tspan' ? base.weight : 400),
      style: st?.trim() === 'italic' ? 'italic' : st ? 'normal' : (m[1] === 'tspan' ? base.style : 'normal'),
    };
    if (m[1] === 'text') base = cur;
    if (cur.fam) out.set(`${squashFamily(cur.fam)}|${cur.weight}|${cur.style}`, { key: squashFamily(cur.fam), weight: cur.weight, style: cur.style });
  }
  return [...out.values()];
}

/** The face CSS font matching picks for a weight (CSS Fonts 4 §5.2); the later of equal faces wins. */
export function matchFace(faces: Face[], weight: number, style: string): Face | undefined {
  const pool = faces.filter(f => f.style === style).length ? faces.filter(f => f.style === style) : faces;
  const ws = [...new Set(pool.map(f => f.weight))];
  const down = ws.filter(w => w < weight).sort((a, b) => b - a), up = ws.filter(w => w > weight).sort((a, b) => a - b);
  const order = ws.includes(weight) ? [weight]
    : weight >= 400 && weight <= 500 ? [...up.filter(w => w <= 500), ...down, ...up.filter(w => w > 500)]
    : weight < 400 ? [...down, ...up] : [...up, ...down];
  const w = order[0];
  return w === undefined ? undefined : pool.filter(f => f.weight === w).pop();
}

export function prerenderFonts(svg: string, project: string, projectDir: string): PrerenderFonts {
  const fams = svgFamilies(svg);
  if (fams.size === 0) return { css: '', preload: [] };
  const faces: Face[] = [];
  const rules: string[] = [];
  let rows: Array<{ path: string; kind: string; sha256?: string }> = [];
  try { rows = [...collectAssets(projectDir), ...collectLibraryAssets()]; } catch { rows = []; }
  for (const r of rows) {
    const file = r.path.split('/').pop() ?? '';
    if (r.kind !== 'fonts' || !isFontFile(file)) continue;
    const name = fams.get(squashFamily(fontFamilyFromFilename(file)));
    if (!name) continue;
    const url = assetUrl(project, r.path) + (r.sha256 ? `?v=${r.sha256.slice(0, 16)}` : '');
    rules.push(face(name, url, fontWeightFromFilename(file), fontStyleFromFilename(file)));
    faces.push({ family: squashFamily(name), url, weight: Number(fontWeightFromFilename(file)) || 400, style: fontStyleFromFilename(file) });
  }
  // Bundled faces last, as the app adds them last (font-loader ensureDesignFonts): the later face wins.
  for (const f of bundledFaces()) {
    const name = fams.get(squashFamily(f.family));
    if (!name) continue;
    rules.push(face(name, `/__fonts/${encodeURIComponent(f.file)}`, f.weight, f.style));
    faces.push({ family: squashFamily(name), url: `/__fonts/${encodeURIComponent(f.file)}`, weight: f.weight, style: f.style });
  }
  // The faces the text will fetch, named up front so they download with the HTML.
  const preload = new Set<string>();
  for (const u of usedFaces(svg)) {
    const hit = matchFace(faces.filter(f => f.family === u.key), u.weight, u.style);
    if (hit) preload.add(hit.url);
  }
  return { css: rules.join(''), preload: [...preload] };
}
