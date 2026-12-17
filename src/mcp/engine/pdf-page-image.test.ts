import { describe, it, expect, vi, beforeEach } from 'vitest';

const jpegOut: { buf: Buffer | null } = { buf: null };
vi.mock('./asset-jpeg', () => ({
  pngsToJpegs: vi.fn((pngs: Buffer[]) => pngs.map(() => jpegOut.buf)),
  sofBeforeHuffman: (b: Buffer) => b,
}));

vi.mock('../../utils/raster-cache', () => ({ bytesKey: () => 'k', cacheGet: () => null, cachePut: () => undefined }));

import { pageImage, pageJpegs } from './pdf-build';
import { pngsToJpegs } from './asset-jpeg';

describe('pageImage — the PDF page raster format', () => {
  beforeEach(() => { vi.mocked(pngsToJpegs).mockClear(); });

  it('uses the JPEG when it is smaller (grain / photo pages), asking for full chroma', () => {
    jpegOut.buf = Buffer.alloc(10, 1);
    const r = pageImage(Buffer.alloc(100, 2));
    expect(r.fmt).toBe('JPEG');
    expect(r.uri.startsWith('data:image/jpeg;base64,')).toBe(true);
    expect(vi.mocked(pngsToJpegs).mock.calls[0]?.[1]).toEqual({ fullChroma: true });
  });

  it('keeps the lossless PNG when it is already smaller (flat pages)', () => {
    jpegOut.buf = Buffer.alloc(200, 1);
    const r = pageImage(Buffer.alloc(100, 2));
    expect(r.fmt).toBe('PNG');
    expect(r.uri.startsWith('data:image/png;base64,')).toBe(true);
  });

  it('falls back to PNG when the encoder is unavailable', () => {
    jpegOut.buf = null;
    expect(pageImage(Buffer.alloc(100, 2)).fmt).toBe('PNG');
  });

  it('encodes every page in one batch, and takes a JPEG the caller already has', () => {
    jpegOut.buf = Buffer.alloc(10, 1);
    expect(pageJpegs([Buffer.alloc(100, 2), Buffer.alloc(100, 3), Buffer.alloc(100, 4)])).toHaveLength(3);
    expect(vi.mocked(pngsToJpegs)).toHaveBeenCalledTimes(1);
    expect(vi.mocked(pngsToJpegs).mock.calls[0]?.[0]).toHaveLength(3);
    expect(pageImage(Buffer.alloc(100, 2), Buffer.alloc(5)).fmt).toBe('JPEG');
    expect(pageImage(Buffer.alloc(100, 2), null).fmt).toBe('PNG');
    expect(vi.mocked(pngsToJpegs)).toHaveBeenCalledTimes(1);
  });
});
