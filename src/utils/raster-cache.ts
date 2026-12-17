/**
 * Content-addressed PNG cache for resvg renders.
 *
 * A carousel page took 8–16 s in resvg (grain + soft shadows at 2×), and the
 * same unchanged page is rendered again and again: export after export, the
 * phone's PDF job after an MCP export, previews, thumbnails. The key is the
 * exact SVG text + render options, so a hit is byte-for-byte what resvg would
 * draw; any edit to the page changes the key. Only PNG-only jobs are cached
 * (video frames ask for pixels and never repeat).
 *
 * Off with FOLIO_RASTER_CACHE=0; directory FOLIO_RASTER_CACHE_DIR (default:
 * the OS temp dir). Oldest entries are evicted past FOLIO_RASTER_CACHE_MB.
 */
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { createHash } from 'crypto';

const DEFAULT_MB = 512;
let writes = 0;

export function cacheEnabled(): boolean {
  return process.env['FOLIO_RASTER_CACHE'] !== '0';
}

export function cacheDir(): string {
  return process.env['FOLIO_RASTER_CACHE_DIR'] || path.join(os.tmpdir(), 'folio-raster-cache');
}

/** The renderer's own version: an upgrade must never serve the old renderer's pixels. */
function rendererVersion(): string {
  try {
    return String((require('@resvg/resvg-js/package.json') as { version?: string }).version ?? '?');
  } catch {
    return '?';
  }
}
const SALT = `resvg@${rendererVersion()}`;

/** Key for bytes derived from a render (e.g. its JPEG): a hash of the render itself. */
export function bytesKey(bytes: Buffer, tag: string): string {
  return createHash('sha256').update(tag).update('\0').update(bytes).digest('hex');
}

/** Stable key for one render: the renderer version, the SVG and every option that changes pixels. */
export function rasterKey(svg: string, opts: unknown): string {
  return createHash('sha256').update(SALT).update('\0').update(svg).update('\0').update(JSON.stringify(opts ?? {})).digest('hex');
}

/** Width/height from a PNG's IHDR, or null when the bytes are not a PNG. */
export function pngSize(png: Buffer): { width: number; height: number } | null {
  if (png.length < 24 || png.readUInt32BE(12) !== 0x49484452) return null;
  return { width: png.readUInt32BE(16), height: png.readUInt32BE(20) };
}

export type CacheExt = 'png' | 'jpg' | 'rgba';

const valid = (bytes: Buffer, ext: CacheExt): boolean => {
  if (ext === 'png') return pngSize(bytes) !== null;
  if (ext === 'jpg') return bytes.length > 3 && bytes[0] === 0xff && bytes[1] === 0xd8;
  return bytes.length >= 8 && bytes.length === 8 + bytes.readUInt32LE(0) * bytes.readUInt32LE(4) * 4;
};

/** The cached bytes for `key` (a PNG, or a derived JPEG), refreshing their age so busy entries survive eviction. */
export function cacheGet(key: string, ext: CacheExt = 'png'): Buffer | null {
  if (!cacheEnabled()) return null;
  const file = path.join(cacheDir(), `${key}.${ext}`);
  try {
    const png = fs.readFileSync(file);
    if (!valid(png, ext)) return null;
    const now = new Date();
    fs.utimesSync(file, now, now);
    return png;
  } catch {
    return null;
  }
}

/** Store a render (atomic: temp file + rename). Failures are ignored — a cache never breaks a render. */
export function cachePut(key: string, png: Buffer, ext: CacheExt = 'png'): void {
  if (!cacheEnabled() || !valid(png, ext)) return;
  try {
    const dir = cacheDir();
    fs.mkdirSync(dir, { recursive: true });
    const tmp = path.join(dir, `${key}.${process.pid}.tmp`);
    fs.writeFileSync(tmp, png);
    fs.renameSync(tmp, path.join(dir, `${key}.${ext}`));
    if (++writes % 32 === 0) evict(dir);
  } catch {
    // disk full or read-only: render without the cache
  }
}

/** Drop the least-recently-used entries until the cache fits its cap. */
export function evict(dir = cacheDir(), capMb = Number(process.env['FOLIO_RASTER_CACHE_MB']) || DEFAULT_MB): void {
  const files = fs.readdirSync(dir).filter(f => /\.(png|jpg|rgba)$/.test(f)).map(f => {
    const st = fs.statSync(path.join(dir, f));
    return { f, size: st.size, at: st.mtimeMs };
  }).sort((a, b) => b.at - a.at);
  let total = 0;
  for (const e of files) {
    total += e.size;
    if (total > capMb * 1024 * 1024) fs.rmSync(path.join(dir, e.f), { force: true });
  }
}
