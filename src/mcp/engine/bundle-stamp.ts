/**
 * Is the editor bundle built from the source the server runs?
 *
 * The renderer is shared: the server draws exports from src, the editor draws
 * from dist. Deploying src without a dist rebuild left the editor on the old
 * renderer — share links drew collapsed spaces and fused words that every PNG
 * had already fixed, and nothing said so. The build writes
 * dist/assets/build-stamp.json (vite.config.ts, folioBuildStampPlugin): every
 * src file the bundle holds, each with a content hash. Here the server hashes
 * the same files and names the ones that changed since the build.
 */
import * as crypto from 'crypto';
import * as fs from 'fs';
import * as path from 'path';

export interface BuildStamp { built: string; files: Record<string, string> }
export interface BundleFreshness { fresh: boolean | null; built?: string; stale_files?: string[]; note?: string }

/** Short content hash of one file — the build plugin uses the same. */
export function fileHash(text: string | Buffer): string {
  return crypto.createHash('sha256').update(text).digest('hex').slice(0, 12);
}

/** Compare a stamp with the files under `root` today. Missing files count as changed. */
export function compareStamp(stamp: BuildStamp, root: string): string[] {
  const stale: string[] = [];
  for (const [rel, hash] of Object.entries(stamp.files)) {
    let now = '';
    try { now = fileHash(fs.readFileSync(path.join(root, rel))); } catch { now = ''; }
    if (now !== hash) stale.push(rel);
  }
  return stale.sort();
}

let cached: { at: number; value: BundleFreshness } | null = null;

/** The live editor bundle against the live src (cached a minute: a deploy restarts the server anyway). */
export function bundleFreshness(distDir = path.resolve(process.env['FOLIO_DIST_DIR'] ?? 'dist'), root = process.cwd(), now = Date.now()): BundleFreshness {
  if (cached && now - cached.at < 60_000) return cached.value;
  let value: BundleFreshness;
  try {
    const stamp = JSON.parse(fs.readFileSync(path.join(distDir, 'assets', 'build-stamp.json'), 'utf8')) as BuildStamp;
    const stale = compareStamp(stamp, root);
    value = stale.length
      ? { fresh: false, built: stamp.built, stale_files: stale.slice(0, 20), note: `The editor bundle predates ${stale.length} client source change(s): the editor can draw differently from the export until dist is rebuilt.` }
      : { fresh: true, built: stamp.built };
  } catch {
    value = { fresh: null, note: 'No build stamp in dist — freshness unknown (bundle built before stamps).' };
  }
  cached = { at: now, value };
  return value;
}

/** Test hook. */
export function _resetBundleFreshness(): void { cached = null; }
