// GET /__library/thumb?d=<relKey> — render + cache one design thumbnail.
//
// Split out of static-server.ts, which had reached the 700-line ceiling. The
// endpoint is self-contained: given a design key it answers a PNG, a 304, or a
// reason it cannot. Auth stays at the front door in static-server, because
// every /__library/* route shares it; what lives here is resolve → cache →
// render → serve.
//
// The cache is two-layered and BOTH layers have to agree on what "unchanged"
// means: a file under <projects>/.library/thumbs/ and an ETag the browser
// holds. Each is keyed on the design's mtime AND the renderer fingerprint —
// mtime alone answers "has the design changed?" and leaves "has the code that
// draws it changed?" unasked, so a renderer fix would reach neither the file on
// disk nor the copy in the browser.
import * as fs from 'fs';
import * as path from 'path';
import { renderThumb, thumbFileName, pruneStaleThumbs, thumbFingerprint } from '../mcp/engine/library-gallery';
import { pngToJpeg } from '../mcp/engine/asset-jpeg';

export interface ThumbContext {
  /** Root of the projects directory — thumbs cache under <root>/.library/thumbs. */
  projectsDir: string;
  /** Resolve a relative design key to an absolute path, or null if it escapes. */
  resolveDesign: (rel: string) => string | null;
  /** Concurrency gate: rasterizing blocks the single event loop. */
  heavy: { tryAcquire: () => boolean; release: () => void };
}

// `Uint8Array<ArrayBuffer>`, not a bare `Uint8Array`: the latter widens to
// ArrayBufferLike, which a SharedArrayBuffer could back, and so is not a valid
// BodyInit. The copy at the call site is what makes it a plain ArrayBuffer.
const image = (body: Uint8Array<ArrayBuffer>, etag: string): Response => new Response(body, {
  status: 200,
  headers: { 'Content-Type': body[0] === 0xff && body[1] === 0xd8 ? 'image/jpeg' : 'image/png', ETag: etag, 'Cache-Control': 'no-cache' },
});

/** PNGs above this are tried as JPEG (grain and photos: a 360px card was up to 363 KB as PNG). */
const JPEG_TRY_BYTES = 48 * 1024;

/**
 * The smaller of a thumbnail's PNG and a full-chroma JPEG of it. A thumbnail
 * is drawn on white, so JPEG loses no alpha. On a phone the Library fetches a
 * screenful of these at once; their size is the wait.
 */
export function smallerThumb(body: Buffer): Buffer {
  if (body.length < JPEG_TRY_BYTES || body[0] !== 0x89) return body;
  const jpg = pngToJpeg(body, { fullChroma: true });
  return jpg && jpg.length < body.length ? jpg : body;
}

/** How long a cache-miss waits for a render slot before answering 503. A
 *  Library page asks for every card's thumbnail at once; rejecting all but the
 *  first few left most cards blank. Waiting turns the burst into a queue. */
export const THUMB_WAIT_MS = 20_000;
const sleep = (ms: number): Promise<void> => new Promise(r => setTimeout(r, ms));

async function acquireSlot(heavy: ThumbContext['heavy'], waitMs: number): Promise<boolean> {
  const until = Date.now() + waitMs;
  for (let delay = 25; ; delay = Math.min(delay * 2, 250)) {
    if (heavy.tryAcquire()) return true;
    if (Date.now() >= until) return false;
    await sleep(delay);
  }
}

/** Serve one thumbnail. The caller has already authorised the request. */
export async function serveLibraryThumb(req: Request, url: URL, ctx: ThumbContext, waitMs = THUMB_WAIT_MS): Promise<Response> {
  const d = url.searchParams.get('d') ?? '';
  if (!d || d.includes('..') || path.isAbsolute(d)) return new Response('Bad design key', { status: 400 });
  const abs = ctx.resolveDesign(d);
  if (!abs || !fs.existsSync(abs) || fs.statSync(abs).isDirectory()) return new Response('Not found', { status: 404 });

  const mtime = Math.floor(fs.statSync(abs).mtimeMs);
  // The renderer goes in the ETag as well as the filename. Without it a browser
  // holding the old tag is answered 304 and goes on showing a pre-fix thumbnail
  // even once the server would render a correct one.
  const etag = `"t${mtime}-${thumbFingerprint()}"`;
  if (req.headers.get('if-none-match') === etag) {
    return new Response(null, { status: 304, headers: { ETag: etag, 'Cache-Control': 'no-cache' } });
  }

  const thumbsDir = path.join(ctx.projectsDir, '.library', 'thumbs');
  const cachePath = path.join(thumbsDir, thumbFileName(abs));
  let body: Buffer | null = null;
  try { if (fs.existsSync(cachePath) && fs.statSync(cachePath).mtimeMs >= mtime) body = fs.readFileSync(cachePath); }
  catch { /* unreadable cache — re-render below */ }
  // A heavy PNG already cached (before JPEG thumbs existed) is re-encoded once and kept.
  if (body && body[0] === 0x89 && body.length >= JPEG_TRY_BYTES) {
    const small = smallerThumb(body);
    if (small !== body) { body = small; try { fs.writeFileSync(cachePath, body); } catch { /* serve it anyway */ } }
  }

  // cached=1 (the editor's instant preview while it boots): a fresh cached thumbnail
  // or nothing. A render here would take the server's one core from the open itself.
  if (!body && url.searchParams.get('cached') === '1') return new Response('No cached preview', { status: 404, headers: { 'Cache-Control': 'no-store' } });
  if (!body) {
    // Cap concurrent renders; a burst of cache-misses queues for a slot rather
    // than failing. Cache hits above skip the gate.
    if (!(await acquireSlot(ctx.heavy, waitMs))) {
      return new Response('Server busy — retry shortly', { status: 503, headers: { 'Retry-After': '1', 'Cache-Control': 'no-store' } });
    }
    try { body = renderThumb(abs); if (body) body = smallerThumb(body); } finally { ctx.heavy.release(); }
    if (body) {
      try {
        fs.mkdirSync(thumbsDir, { recursive: true });
        fs.writeFileSync(cachePath, body);
        pruneStaleThumbs(thumbsDir, abs);
      } catch { /* serve it uncached */ }
    }
  }
  if (!body) return new Response('No preview', { status: 404 });
  // Wrap in a fresh ArrayBuffer-backed view: renderThumb's Buffer is typed
  // Buffer<ArrayBufferLike>, which a SharedArrayBuffer could back and so is not
  // a valid BodyInit; a copied Uint8Array always is.
  return image(new Uint8Array(body), etag);
}
