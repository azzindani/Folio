import { describe, it, expect, vi, beforeEach } from 'vitest';

const jpegOut: { buf: Buffer | null } = { buf: null };
vi.mock('./asset-jpeg', () => ({ pngToJpeg: vi.fn(() => jpegOut.buf), sofBeforeHuffman: (b: Buffer) => b }));

vi.mock('../../utils/raster-cache', () => ({ bytesKey: () => 'k', cacheGet: () => null, cachePut: () => undefined }));

import { pageImage } from './pdf-build';
import { pngToJpeg } from './asset-jpeg';

describe('pageImage — the PDF page raster format', () => {
  beforeEach(() => { vi.mocked(pngToJpeg).mockClear(); });

  it('uses the JPEG when it is smaller (grain / photo pages), asking for full chroma', () => {
    jpegOut.buf = Buffer.alloc(10, 1);
    const r = pageImage(Buffer.alloc(100, 2));
    expect(r.fmt).toBe('JPEG');
    expect(r.uri.startsWith('data:image/jpeg;base64,')).toBe(true);
    expect(vi.mocked(pngToJpeg).mock.calls[0][1]).toEqual({ fullChroma: true });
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
});
