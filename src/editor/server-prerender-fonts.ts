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

export function prerenderFontFaces(svg: string, project: string, projectDir: string): string {
  const fams = svgFamilies(svg);
  if (fams.size === 0) return '';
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
  }
  // Bundled faces last, as the app adds them last (font-loader ensureDesignFonts): the later face wins.
  for (const f of bundledFaces()) {
    const name = fams.get(squashFamily(f.family));
    if (name) rules.push(face(name, `/__fonts/${encodeURIComponent(f.file)}`, f.weight, f.style));
  }
  return rules.join('');
}
