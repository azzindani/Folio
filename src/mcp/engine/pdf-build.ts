// Hybrid vector PDF page builder (server-side, no browser/Chromium).
//
// A page becomes: a high-DPI resvg raster of everything EXCEPT the vectorizable
// text (backgrounds, gradients, shapes, effects, charts) + the text drawn as
// real jsPDF glyphs on top. Result: text is selectable/copyable AND stays sharp
// at any zoom, while the visual fidelity of gradients/effects is preserved by
// the raster. Text we can't place exactly (gradient fill, rotation, curved
// paths, unbundled fonts) is simply left in the raster — never worse than the
// old all-raster PDF.

import { rasterize, type RasterJob } from '../../utils/resvg-isolate';
import { resvgFontOption } from './fonts';
import { serializeSVGElement } from './svg-export';
import { extractVectorTextCandidates, type VectorTextRun } from '../../export/pdf-vector-text';
import { PX2PT, drawVectorRun, type PdfTextDoc } from '../../export/pdf-draw';
import { pickFont, fontFileBase64, type FontPick } from './pdf-fonts';
import { pngsToJpegs, sofBeforeHuffman } from './asset-jpeg';
import { bytesKey, cacheGet, cachePut } from '../../utils/raster-cache';

/** Minimal slice of the jsPDF surface the builder touches (draw + raster). */
export interface PdfDoc extends PdfTextDoc {
  addImage(data: string, fmt: string, x: number, y: number, w: number, h: number, alias?: string, compression?: string): void;
}

export interface PdfPageInput {
  /** Live rendered SVG element for this page (walked + mutated in place). */
  svg: SVGSVGElement;
  width: number;
  height: number;
}

/** A page split for the PDF: the SVG left for the raster + the text drawn as glyphs. */
export interface PreparedPdfPage {
  /** Serialized SVG with the vectorized text removed (the raster must not paint it twice). */
  svg: string;
  draw: { run: VectorTextRun; pick: FontPick }[];
  width: number;
  height: number;
}

/** Pick the text to vectorize and strip it from the live SVG (mutates `page.svg`). */
export function prepareVectorPdfPage(page: PdfPageInput, projectDir?: string): PreparedPdfPage {
  const draw: { run: VectorTextRun; pick: FontPick }[] = [];
  for (const cand of extractVectorTextCandidates(page.svg)) {
    const picks = cand.runs.map(r => pickFont(r.family, r.weight, projectDir));
    if (picks.some(p => p === null)) continue; // unbundled font → keep in raster
    cand.el.remove();
    cand.runs.forEach((run, i) => draw.push({ run, pick: picks[i] as FontPick }));
  }
  return { svg: serializeSVGElement(page.svg), draw, width: page.width, height: page.height };
}

/** The resvg job that rasterizes a prepared page at `scale`. */
export function pdfRasterJob(prep: PreparedPdfPage, scale: number, projectDir?: string): RasterJob {
  return { svg: prep.svg, opts: { fitTo: { mode: 'zoom', value: scale }, background: 'rgba(255,255,255,1)', font: resvgFontOption(projectDir) } };
}

/**
 * Lay a prepared page into `pdf`: its raster, then its text as real glyphs.
 * `registered` tracks fonts already embedded so each TTF is added once.
 * `jpg`: the raster's JPEG when already encoded (pageJpegs). Returns the number of vector text runs drawn.
 */
export function finishVectorPdfPage(pdf: PdfDoc, prep: PreparedPdfPage, png: Buffer, registered: Set<string>, jpg?: Buffer | null): number {
  const img = jpg === undefined ? pageImage(png) : pageImage(png, jpg);
  pdf.addImage(img.uri, img.fmt, 0, 0, prep.width * PX2PT, prep.height * PX2PT, undefined, 'FAST');
  for (const { run, pick } of prep.draw) {
    if (!registered.has(pick.alias)) {
      pdf.addFileToVFS(pick.file, fontFileBase64(pick.file));
      pdf.addFont(pick.file, pick.alias, 'normal');
      registered.add(pick.alias);
    }
    drawVectorRun(pdf, run, pick);
  }
  return prep.draw.length;
}

/**
 * Render one page into `pdf` as a vector-text PDF (prepare → raster → finish).
 * Returns the number of vector text runs drawn (0 ⇒ fully raster).
 */
export function addVectorPdfPage(
  pdf: PdfDoc,
  page: PdfPageInput,
  scale: number,
  registered: Set<string>,
  projectDir?: string,
): number {
  const prep = prepareVectorPdfPage(page, projectDir);
  return finishVectorPdfPage(pdf, prep, rasterize(pdfRasterJob(prep, scale, projectDir)).png, registered);
}

/**
 * The page raster as the smaller of PNG and a full-chroma JPEG. Grain, photos
 * and soft shadows defeat PNG (a grained 1080×1350 page at 2× was ~4.7 MB, a
 * 7-page carousel 33 MB); a flat page stays lossless PNG when that is smaller.
 * The raster sits on an opaque white background, so JPEG loses no alpha.
 * `jpg` is the page's JPEG when the caller encoded it already (pageJpegs).
 */
export function pageImage(png: Buffer, jpg: Buffer | null = pageJpegs([png])[0] ?? null): { uri: string; fmt: 'PNG' | 'JPEG' } {
  if (jpg && jpg.length < png.length) return { uri: `data:image/jpeg;base64,${jpg.toString('base64')}`, fmt: 'JPEG' };
  return { uri: `data:image/png;base64,${png.toString('base64')}`, fmt: 'PNG' };
}

/** Every page raster's JPEG (null where encoding failed): cached by raster, misses encoded together. */
export function pageJpegs(pngs: Buffer[]): Array<Buffer | null> {
  // The same page raster re-encodes to the same JPEG: keep it beside the raster cache.
  const keys = pngs.map(p => bytesKey(p, 'pdf-page-jpeg-444-q2'));
  const out: Array<Buffer | null> = keys.map(k => cacheGet(k, 'jpg'));
  const miss = out.map((j, i) => (j ? -1 : i)).filter(i => i >= 0);
  const made = pngsToJpegs(miss.map(i => pngs[i] as Buffer), { fullChroma: true });
  miss.forEach((i, n) => {
    const raw = made[n];
    const jpg = raw ? sofBeforeHuffman(raw) : null;
    if (jpg) cachePut(keys[i] as string, jpg, 'jpg');
    out[i] = jpg;
  });
  return out;
}
