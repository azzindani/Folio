import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { spawnSync } from 'child_process';
import { encode } from 'fast-png';
import { serveLibraryThumb, smallerThumb, type ThumbContext } from './server-thumb';
import { thumbFileName } from '../mcp/engine/library-gallery';
import { thumbFingerprint } from '../mcp/engine/library-gallery';

// Extracted from static-server.ts when that file hit the 700-line ceiling.
// These cover the paths that answer WITHOUT rasterizing — every guard, the
// cache hit, and the two-layer freshness check — so the move is proved to have
// kept the endpoint's behaviour rather than assumed to have.

let root = '';
let design = '';
let acquired = 0;

const ctx = (over: Partial<ThumbContext> = {}): ThumbContext => ({
  projectsDir: root,
  resolveDesign: rel => path.join(root, rel),
  heavy: { tryAcquire: () => { acquired++; return true; }, release: () => { /* counted above */ } },
  ...over,
});

const get = (query: string, headers: Record<string, string> = {}): Request =>
  new Request(`http://x/__library/thumb?${query}`, { headers });

const cacheFileFor = (abs: string): string => path.join(root, '.library', 'thumbs', thumbFileName(abs));

beforeEach(() => {
  acquired = 0;
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'folio-thumbsrv-'));
  fs.mkdirSync(path.join(root, 'proj', 'designs'), { recursive: true });
  design = path.join(root, 'proj', 'designs', 'p.design.yaml');
  fs.writeFileSync(design, 'document:\n  width: 100\n  height: 100\nlayers: []\n', 'utf8');
});
afterEach(() => { fs.rmSync(root, { recursive: true, force: true }); });

describe('what it refuses', () => {
  it('400 with no design key', async () => {
    expect((await serveLibraryThumb(get(''), new URL('http://x/?'), ctx())).status).toBe(400);
  });

  it('400 on a traversal attempt, before touching the disk', async () => {
    const u = new URL('http://x/__library/thumb?d=../../etc/passwd');
    expect((await serveLibraryThumb(get('d=x'), u, ctx())).status).toBe(400);
  });

  it('400 on an absolute path', async () => {
    const u = new URL('http://x/__library/thumb?d=/etc/passwd');
    expect((await serveLibraryThumb(get('d=x'), u, ctx())).status).toBe(400);
  });

  it('404 when the key escapes the projects dir', async () => {
    const u = new URL('http://x/__library/thumb?d=proj/designs/p.design.yaml');
    expect((await serveLibraryThumb(get('d=x'), u, ctx({ resolveDesign: () => null }))).status).toBe(404);
  });

  it('404 for a design that is not there', async () => {
    const u = new URL('http://x/__library/thumb?d=proj/designs/gone.design.yaml');
    expect((await serveLibraryThumb(get('d=x'), u, ctx())).status).toBe(404);
  });

  it('404 for a directory', async () => {
    const u = new URL('http://x/__library/thumb?d=proj/designs');
    expect((await serveLibraryThumb(get('d=x'), u, ctx())).status).toBe(404);
  });

  it('cached=1 never renders: a miss is a 404 and the render gate is untouched', async () => {
    const u = new URL('http://x/__library/thumb?cached=1&d=proj/designs/p.design.yaml');
    const res = await serveLibraryThumb(get('d=x'), u, ctx());
    expect(res.status).toBe(404);
    expect(acquired).toBe(0);
  });

  it('cached=1 serves a fresh cached thumbnail', async () => {
    fs.mkdirSync(path.dirname(cacheFileFor(design)), { recursive: true });
    fs.writeFileSync(cacheFileFor(design), Buffer.from([0x89, 0x50, 0x4e, 0x47, 1, 2, 3]));
    const u = new URL('http://x/__library/thumb?cached=1&d=proj/designs/p.design.yaml');
    expect((await serveLibraryThumb(get('d=x'), u, ctx())).status).toBe(200);
  });

  it('503 only once the wait for a render slot runs out', async () => {
    const u = new URL('http://x/__library/thumb?d=proj/designs/p.design.yaml');
    const res = (await serveLibraryThumb(get('d=x'), u, ctx({ heavy: { tryAcquire: () => false, release: () => { /* never taken */ } } }), 60));
    expect(res.status).toBe(503);
    expect(res.headers.get('Retry-After')).toBe('1');
  });

  it('a burst queues for the gate instead of failing', async () => {
    // A Library page asks for every thumbnail at once: 61 of 66 cards came
    // back 503 and stayed blank when a shut gate meant an instant refusal.
    let free = 0;
    const heavy = { tryAcquire: (): boolean => free++ >= 2, release: (): void => { /* counted above */ } };
    const u = new URL('http://x/__library/thumb?d=proj/designs/p.design.yaml');
    const res = await serveLibraryThumb(get('d=x'), u, ctx({ heavy }), 5_000);
    expect(res.status).not.toBe(503);
    expect(free).toBe(3);
  });
});

describe('the two-layer cache', () => {
  const u = (): URL => new URL('http://x/__library/thumb?d=proj/designs/p.design.yaml');

  const seedCache = (): string => {
    const p = cacheFileFor(design);
    fs.mkdirSync(path.dirname(p), { recursive: true });
    fs.writeFileSync(p, 'cached-bytes');
    const future = Date.now() + 10_000;
    fs.utimesSync(p, future / 1000, future / 1000);
    return p;
  };

  it('serves the cached file without rendering', async () => {
    seedCache();
    const res = (await serveLibraryThumb(get('d=x'), u(), ctx()));
    expect(res.status).toBe(200);
    expect(res.headers.get('Content-Type')).toBe('image/png');
    expect(await res.text()).toBe('cached-bytes');
    expect(acquired, 'took the render gate despite a cache hit').toBe(0);
  });

  it('the ETag carries BOTH the design mtime and the renderer', async () => {
    seedCache();
    const tag = (await serveLibraryThumb(get('d=x'), u(), ctx())).headers.get('ETag') ?? '';
    const mtime = Math.floor(fs.statSync(design).mtimeMs);
    expect(tag).toBe(`"t${mtime}-${thumbFingerprint()}"`);
  });

  it('304s the browser copy when that tag still matches', async () => {
    seedCache();
    const tag = (await serveLibraryThumb(get('d=x'), u(), ctx())).headers.get('ETag') ?? '';
    const res = (await serveLibraryThumb(get('d=x', { 'if-none-match': tag }), u(), ctx()));
    expect(res.status).toBe(304);
  });

  it('does NOT 304 a tag minted before the renderer was part of it', async () => {
    // The whole point. A browser that visited before this fix holds `"t<mtime>"`
    // — the OLD shape, design mtime only. If that still matched, the browser
    // would be answered 304 and go on showing a pre-fix thumbnail for ever.
    // Building the stale tag with a made-up fingerprint instead would prove
    // nothing: it mismatches whether or not the fix is in.
    seedCache();
    const mtime = Math.floor(fs.statSync(design).mtimeMs);
    const legacy = `"t${mtime}"`;
    expect((await serveLibraryThumb(get('d=x', { 'if-none-match': legacy }), u(), ctx())).status).toBe(200);
  });

  it('does not serve a cache file older than the design', async () => {
    const p = seedCache();
    const past = (Date.now() - 60_000) / 1000;
    fs.utimesSync(p, past, past);
    // Falls through to a render, which takes the gate.
    (await serveLibraryThumb(get('d=x'), u(), ctx()));
    expect(acquired).toBe(1);
  });
});

describe('smallerThumb', () => {
  const hasFfmpeg = spawnSync('ffmpeg', ['-version']).status === 0;
  const noisePng = (w: number, h: number): Buffer => {
    const data = new Uint8Array(w * h * 3);
    let x = 7;
    for (let i = 0; i < data.length; i++) { x = (x * 1103515245 + 12345) & 0x7fffffff; data[i] = 180 + Math.floor((i / 3) % w / 8) + (x % 6); }
    return Buffer.from(encode({ width: w, height: h, data, channels: 3 }));
  };

  it('leaves a small PNG alone', () => {
    const small = noisePng(16, 16);
    expect(smallerThumb(small)).toBe(small);
  });

  it.skipIf(!hasFfmpeg)('serves a grainy thumbnail as the smaller JPEG', () => {
    const big = noisePng(360, 450);
    const out = smallerThumb(big);
    expect(out[0]).toBe(0xff);
    expect(out[1]).toBe(0xd8);
    expect(out.length).toBeLessThan(big.length);
  });
});
