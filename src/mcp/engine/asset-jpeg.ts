/**
 * A processed image too heavy as PNG, stored once as JPEG.
 *
 * The process pipeline writes PNG on purpose — re-encoding a photo as JPEG on
 * every edit would compound its artefacts. But grain, noise and photographic
 * detail defeat PNG compression: the first one-shot benchmark grained an A3
 * cover photo and got a 9.6 MB PNG, over the 8 MB asset cap, and the build had
 * to drop the grain. When the PNG will not fit and the image is fully opaque
 * (JPEG has no alpha), one high-quality JPEG encode is the honest trade.
 * ffmpeg does the encoding — the image ships it for sound and video already.
 */
import { spawnSync } from 'child_process';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';

/** True when every pixel of an RGBA buffer is fully opaque. */
export function isOpaque(rgba: Uint8Array | Uint8ClampedArray): boolean {
  for (let i = 3; i < rgba.length; i += 4) if (rgba[i] !== 255) return false;
  return true;
}

/**
 * Encode PNG bytes as a high-quality JPEG, or null when ffmpeg is missing or fails.
 * `fullChroma` keeps colour at full resolution (4:4:4) — small red or yellow
 * marks on a page raster smear at the default 4:2:0.
 */
export function pngToJpeg(png: Buffer, opts: { fullChroma?: boolean } = {}): Buffer | null {
  const chroma = opts.fullChroma ? ['-pix_fmt', 'yuvj444p'] : [];
  const r = spawnSync('ffmpeg', ['-v', 'error', '-f', 'png_pipe', '-i', 'pipe:0', ...chroma, '-q:v', '2', '-f', 'mjpeg', 'pipe:1'], {
    input: png, maxBuffer: 256 * 1024 * 1024,
  });
  return r.status === 0 && r.stdout && r.stdout.length > 0 ? r.stdout : null;
}

/**
 * pngToJpeg for many images at once: one ffmpeg per image, all running together
 * (a 7-page PDF spent 3.2 s encoding its pages one after another). Same
 * encoder and settings, so each result is byte-identical to pngToJpeg's.
 */
export function pngsToJpegs(pngs: Buffer[], opts: { fullChroma?: boolean } = {}): Array<Buffer | null> {
  if (pngs.length <= 1) return pngs.map(p => pngToJpeg(p, opts));
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'folio-jpeg-'));
  try {
    pngs.forEach((p, i) => fs.writeFileSync(path.join(dir, `${i}.png`), p));
    const chroma = opts.fullChroma ? '-pix_fmt yuvj444p' : '';
    const script = `i=0; while [ "$i" -lt "$1" ]; do ffmpeg -v error -f png_pipe -i "$2/$i.png" ${chroma} -q:v 2 -f mjpeg "$2/$i.jpg" & i=$((i+1)); done; wait`;
    spawnSync('sh', ['-c', script, 'sh', String(pngs.length), dir]);
    return pngs.map((_, i) => {
      try {
        const b = fs.readFileSync(path.join(dir, `${i}.jpg`));
        return b.length > 0 ? b : null;
      } catch {
        return null;
      }
    });
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

const isSof = (m: number): boolean => m >= 0xc0 && m <= 0xc3;

/**
 * Move the frame header (SOF) ahead of the Huffman tables (DHT, 0xC4).
 * ffmpeg writes DHT first; jsPDF's JPEG reader counts 0xC4 as a frame header,
 * reads its bytes as the size and embeds a full page as a 2×257 image (every
 * PDF viewer then smears it into streaks). Tables may legally sit on either
 * side of the frame header, so the reordered file decodes identically.
 * Anything unexpected returns the bytes untouched.
 */
export function sofBeforeHuffman(jpg: Buffer): Buffer {
  if (jpg.length < 4 || jpg[0] !== 0xff || jpg[1] !== 0xd8) return jpg;
  const segs: { marker: number; bytes: Buffer }[] = [];
  let p = 2;
  while (p + 4 <= jpg.length && jpg[p] === 0xff && jpg[p + 1] !== 0xda) {
    const end = p + 2 + jpg.readUInt16BE(p + 2);
    if (end > jpg.length) return jpg;
    segs.push({ marker: jpg[p + 1], bytes: jpg.subarray(p, end) });
    p = end;
  }
  if (jpg[p] !== 0xff || jpg[p + 1] !== 0xda) return jpg; // no scan header found
  const sofAt = segs.findIndex(s => isSof(s.marker));
  const dhtAt = segs.findIndex(s => s.marker === 0xc4);
  if (sofAt < 0 || dhtAt < 0 || sofAt < dhtAt) return jpg;
  const [sof] = segs.splice(sofAt, 1);
  segs.splice(dhtAt, 0, sof);
  return Buffer.concat([jpg.subarray(0, 2), ...segs.map(s => s.bytes), jpg.subarray(p)]);
}
