// GET /__fonts/index.json and /__fonts/<file> — the faces the export draws with.
//
// resvg and the vector PDF read src/mcp/fonts; the editor used to ask Google
// Fonts for the same family names, and got a different cut (web Source Serif 4
// is wider than the bundled file, so pinned runs collided on the canvas but not
// in the PNG). Serving the bundle lets the editor register the very same files.
import * as fs from 'fs';
import * as path from 'path';
import { fontsDir } from '../mcp/engine/fonts';
import { fontFamilyFromFilename, fontWeightFromFilename, fontStyleFromFilename, isFontFile, squashFamily } from '../utils/font-name';

export interface BundledFace { family: string; weight: number; style: 'normal' | 'italic'; file: string }

let index: BundledFace[] | null = null;


/** The manifest's real family names, keyed by their squashed form. */
function manifestNames(dir: string): Map<string, string> {
  try {
    const m = JSON.parse(fs.readFileSync(path.join(dir, 'manifest.json'), 'utf8')) as { families?: string[] };
    return new Map((m.families ?? []).map(f => [squashFamily(f), f]));
  } catch { return new Map(); }
}

/** Every bundled face, by family/weight/style (read once). */
export function bundledFaces(dir = fontsDir()): BundledFace[] {
  if (index && dir === fontsDir()) return index;
  let files: string[] = [];
  try { files = fs.readdirSync(dir).filter(isFontFile).sort(); } catch { files = []; }
  const names = manifestNames(dir);
  const out = files.flatMap(file => {
    const guess = fontFamilyFromFilename(file);
    const family = names.get(squashFamily(guess)) ?? guess;
    return family ? [{ family, weight: Number(fontWeightFromFilename(file)) || 400, style: fontStyleFromFilename(file) === 'italic' ? 'italic' as const : 'normal' as const, file }] : [];
  });
  if (dir === fontsDir()) index = out;
  return out;
}

const TYPES: Record<string, string> = { '.ttf': 'font/ttf', '.otf': 'font/otf', '.woff': 'font/woff', '.woff2': 'font/woff2' };

/** The route, or null when the path is not ours. */
export function fontsRoute(pathname: string): Response | null {
  if (!pathname.startsWith('/__fonts/')) return null;
  const name = decodeURIComponent(pathname.slice('/__fonts/'.length));
  if (name === 'index.json') {
    return new Response(JSON.stringify(bundledFaces()), { headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'public, max-age=3600' } });
  }
  if (!bundledFaces().some(f => f.file === name)) return new Response('Not found', { status: 404 });
  const abs = path.join(fontsDir(), name);
  let body: Buffer;
  try { body = fs.readFileSync(abs); } catch { return new Response('Not found', { status: 404 }); }
  return new Response(new Uint8Array(body), { headers: { 'Content-Type': TYPES[path.extname(name).toLowerCase()] ?? 'application/octet-stream', 'Cache-Control': 'public, max-age=86400' } });
}
