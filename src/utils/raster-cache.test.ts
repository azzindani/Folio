import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { cacheGet, cachePut, evict, pngSize, rasterKey } from './raster-cache';
import { rasterizeSync } from './resvg-isolate';

const SQUARE = '<svg xmlns="http://www.w3.org/2000/svg" width="40" height="30"><rect x="10" y="5" width="20" height="20" fill="#E4572E"/></svg>';
let dir = '';

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'raster-cache-test-'));
  process.env['FOLIO_RASTER_CACHE_DIR'] = dir;
  delete process.env['FOLIO_RASTER_CACHE'];
});
afterEach(() => {
  fs.rmSync(dir, { recursive: true, force: true });
  delete process.env['FOLIO_RASTER_CACHE_DIR'];
});

describe('raster cache', () => {
  it('keys on the SVG and on every option', () => {
    expect(rasterKey(SQUARE, { a: 1 })).toBe(rasterKey(SQUARE, { a: 1 }));
    expect(rasterKey(SQUARE, { a: 1 })).not.toBe(rasterKey(SQUARE, { a: 2 }));
    expect(rasterKey(SQUARE, {})).not.toBe(rasterKey(SQUARE.replace('#E4572E', '#000000'), {}));
  });

  it('a second identical render is served from disk, byte for byte', () => {
    const [first] = rasterizeSync([{ svg: SQUARE }], { isolate: false });
    expect(fs.readdirSync(dir).filter(f => f.endsWith('.png')).length).toBe(1);
    const [again] = rasterizeSync([{ svg: SQUARE }], { isolate: false });
    expect(again?.png.equals(first?.png ?? Buffer.alloc(0))).toBe(true);
    expect([again?.width, again?.height]).toEqual([40, 30]);
  });

  it('pixel jobs (video frames) are never cached', () => {
    rasterizeSync([{ svg: SQUARE, want: 'pixels' }], { isolate: false });
    expect(fs.readdirSync(dir).length).toBe(0);
  });

  it('FOLIO_RASTER_CACHE=0 turns it off', () => {
    process.env['FOLIO_RASTER_CACHE'] = '0';
    rasterizeSync([{ svg: SQUARE }], { isolate: false });
    expect(fs.existsSync(dir) ? fs.readdirSync(dir).length : 0).toBe(0);
  });

  it('ignores bytes that are not a PNG and evicts the oldest past the cap', () => {
    cachePut('junk', Buffer.from('not a png'));
    expect(cacheGet('junk')).toBeNull();
    const [r] = rasterizeSync([{ svg: SQUARE }], { isolate: false });
    const png = r?.png ?? Buffer.alloc(0);
    expect(pngSize(png)).toEqual({ width: 40, height: 30 });
    for (let i = 0; i < 5; i++) cachePut(`k${i}`, png);
    evict(dir, (png.length * 2.5) / (1024 * 1024));
    expect(fs.readdirSync(dir).filter(f => f.endsWith('.png')).length).toBe(2);
  });
});

describe('raster cache — opt-in pixel jobs', () => {
  it('a pixel job that opts in comes back from disk with the same pixels; one that does not is never stored', () => {
    const [first] = rasterizeSync([{ svg: SQUARE, want: 'pixels', cache: true }], { isolate: false });
    expect(fs.readdirSync(dir).filter(f => f.endsWith('.rgba')).length).toBe(1);
    const [again] = rasterizeSync([{ svg: SQUARE, want: 'pixels', cache: true }], { isolate: false });
    expect([again?.width, again?.height]).toEqual([40, 30]);
    expect(Buffer.from(again?.pixels ?? []).equals(Buffer.from(first?.pixels ?? []))).toBe(true);
    rasterizeSync([{ svg: SQUARE.replace('#E4572E', '#111111'), want: 'pixels' }], { isolate: false });
    expect(fs.readdirSync(dir).filter(f => f.endsWith('.rgba')).length).toBe(1);
  });
});
