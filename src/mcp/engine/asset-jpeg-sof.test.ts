import { describe, it, expect } from 'vitest';
import { spawnSync } from 'child_process';
import { encode } from 'fast-png';
import { jsPDF } from 'jspdf';
import { pngToJpeg, pngsToJpegs, sofBeforeHuffman } from './asset-jpeg';

const hasFfmpeg = spawnSync('ffmpeg', ['-version']).error === undefined;

/** A marker segment: FF <marker> <len hi> <len lo> <payload>. */
const seg = (marker: number, payload: number[]): number[] => {
  const len = payload.length + 2;
  return [0xff, marker, len >> 8, len & 0xff, ...payload];
};

/** SOF0 payload for a w×h, 3-component frame. */
const sofPayload = (w: number, h: number): number[] => [8, h >> 8, h & 0xff, w >> 8, w & 0xff, 3, 1, 0x11, 0, 2, 0x11, 1, 3, 0x11, 1];

/** Widths/heights jsPDF wrote into the PDF's image dictionaries. */
function embeddedSize(jpg: Buffer): { w: number; h: number } {
  const pdf = new jsPDF({ unit: 'pt', format: [100, 100] });
  pdf.addImage(`data:image/jpeg;base64,${jpg.toString('base64')}`, 'JPEG', 0, 0, 100, 100);
  const out = pdf.output();
  const w = /\/Width (\d+)/.exec(out);
  const h = /\/Height (\d+)/.exec(out);
  return { w: Number(w?.[1]), h: Number(h?.[1]) };
}

describe('sofBeforeHuffman', () => {
  // ffmpeg's layout: SOI · COM · DQT · DHT · SOF0 · SOS…
  const ffmpegLike = Buffer.from([
    0xff, 0xd8,
    ...seg(0xfe, [0x4c, 0x61, 0x76, 0x63]),
    ...seg(0xdb, [0, ...new Array(64).fill(1)]),
    ...seg(0xc4, [0, 0, 1, 1, ...new Array(14).fill(0), 0]),
    ...seg(0xc0, sofPayload(2160, 2700)),
    0xff, 0xda, 0, 12, 3, 1, 0, 2, 0x11, 3, 0x11, 0, 0x3f, 0, 0x12, 0x34, 0xff, 0xd9,
  ]);

  it('moves the frame header ahead of the Huffman tables, keeping every byte', () => {
    const out = sofBeforeHuffman(ffmpegLike);
    expect(out.length).toBe(ffmpegLike.length);
    const sof = out.indexOf(Buffer.from([0xff, 0xc0]));
    const dht = out.indexOf(Buffer.from([0xff, 0xc4]));
    expect(sof).toBeGreaterThan(0);
    expect(sof).toBeLessThan(dht);
    expect(out.subarray(out.indexOf(Buffer.from([0xff, 0xda])))).toEqual(ffmpegLike.subarray(ffmpegLike.indexOf(Buffer.from([0xff, 0xda]))));
  });

  it('is what jsPDF needs to read the real size (it reads 0xC4 as a frame header)', () => {
    expect(embeddedSize(ffmpegLike)).not.toEqual({ w: 2160, h: 2700 });
    expect(embeddedSize(sofBeforeHuffman(ffmpegLike))).toEqual({ w: 2160, h: 2700 });
  });

  it('leaves an already-ordered or unparseable file untouched', () => {
    const ordered = sofBeforeHuffman(ffmpegLike);
    expect(sofBeforeHuffman(ordered)).toBe(ordered);
    const junk = Buffer.from([1, 2, 3, 4, 5]);
    expect(sofBeforeHuffman(junk)).toBe(junk);
  });

  it.skipIf(!hasFfmpeg)('a real ffmpeg page JPEG embeds at its true size', () => {
    const w = 96, h = 120;
    const data = new Uint8Array(w * h * 3).map((_, i) => (i * 37) % 251);
    const png = Buffer.from(encode({ width: w, height: h, data, channels: 3 }));
    const jpg = pngToJpeg(png, { fullChroma: true });
    expect(jpg).not.toBeNull();
    expect(embeddedSize(sofBeforeHuffman(jpg as Buffer))).toEqual({ w, h });
  });

  it.skipIf(!hasFfmpeg)('encodes a batch together, byte-identical to one at a time', () => {
    const pngs = [11, 23, 37].map(k => {
      const data = new Uint8Array(64 * 48 * 3).map((_, i) => (i * k) % 251);
      return Buffer.from(encode({ width: 64, height: 48, data, channels: 3 }));
    });
    const batch = pngsToJpegs(pngs, { fullChroma: true });
    expect(batch.map(b => b?.length ?? 0).every(n => n > 0)).toBe(true);
    pngs.forEach((p, i) => expect(batch[i]?.equals(pngToJpeg(p, { fullChroma: true }) as Buffer)).toBe(true));
  });
});
