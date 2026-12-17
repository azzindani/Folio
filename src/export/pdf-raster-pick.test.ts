import { describe, it, expect } from 'vitest';
import { smallerPageRaster } from './pdf-raster-pick';

describe('smallerPageRaster', () => {
  it('keeps the PNG when the page cannot be decoded (never breaks the export)', async () => {
    const png = 'data:image/png;base64,AAAA';
    const r = await smallerPageRaster(png);
    expect(r).toEqual({ uri: png, fmt: 'PNG' });
  });
});
