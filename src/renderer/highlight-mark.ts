// The band behind highlighted words.
//
// "band" is the flat rounded rectangle it always was. "marker" is a highlighter
// stroke: the lower ~60% of the words, ragged at both ends, a hair off level, and
// multiplied into the paper so the ink shows through — the look a model otherwise
// hand-draws as a path behind every headline. The shape varies per run but is
// seeded by the run itself (never Math.random in the render path), so the same
// design always draws the same marks.
import { createSVGElement } from './svg-utils';

export type HighlightStyle = 'band' | 'marker';

export interface MarkAt {
  /** Left edge of the words, baseline y, the words' width, the font size. */
  x: number; baseline: number; width: number; fontSize: number;
  /** Anything stable that tells two runs apart (line + text). */
  seed: string;
}

/** Deterministic 0..1 values from a string (FNV-1a, then an LCG). */
function wobble(seed: string): () => number {
  let h = 2166136261;
  for (let i = 0; i < seed.length; i++) { h ^= seed.charCodeAt(i); h = Math.imul(h, 16777619) >>> 0; }
  return () => { h = (Math.imul(h, 1664525) + 1013904223) >>> 0; return h / 4294967296; };
}

const f = (v: number): string => (Math.round(v * 10) / 10).toString();

/** The marker stroke's outline: four ragged corners joined by gently bowed edges. */
export function markerPath(at: MarkAt): string {
  const r = wobble(at.seed), fs = at.fontSize;
  const j = (amp: number): number => (r() - 0.5) * 2 * amp * fs;
  const x0 = at.x - fs * 0.1, x1 = at.x + at.width + fs * 0.12;
  const top = at.baseline - fs * 0.42, bot = at.baseline + fs * 0.16;
  const tilt = j(0.03);
  const tl = { x: x0 + j(0.03), y: top - tilt + j(0.02) }, tr = { x: x1 + j(0.03), y: top + tilt + j(0.02) };
  const br = { x: x1 + j(0.04), y: bot + tilt + j(0.02) }, bl = { x: x0 + j(0.04), y: bot - tilt + j(0.02) };
  const midT = (tl.y + tr.y) / 2 - fs * 0.03, midB = (bl.y + br.y) / 2 + fs * 0.03;
  return [
    `M ${f(tl.x)} ${f(tl.y)}`,
    `C ${f(tl.x + (tr.x - tl.x) * 0.35)} ${f(midT)}, ${f(tl.x + (tr.x - tl.x) * 0.7)} ${f(midT)}, ${f(tr.x)} ${f(tr.y)}`,
    `C ${f(tr.x + fs * 0.05)} ${f(tr.y + (br.y - tr.y) * 0.3)}, ${f(br.x + fs * 0.04)} ${f(br.y - (br.y - tr.y) * 0.3)}, ${f(br.x)} ${f(br.y)}`,
    `C ${f(br.x - (br.x - bl.x) * 0.3)} ${f(midB)}, ${f(br.x - (br.x - bl.x) * 0.65)} ${f(midB)}, ${f(bl.x)} ${f(bl.y)}`,
    `C ${f(bl.x - fs * 0.05)} ${f(bl.y - (bl.y - tl.y) * 0.3)}, ${f(tl.x - fs * 0.04)} ${f(tl.y + (bl.y - tl.y) * 0.3)}, ${f(tl.x)} ${f(tl.y)} Z`,
  ].join(' ');
}

/** The element to put behind one highlighted run. */
export function highlightMark(color: string, style: HighlightStyle | undefined, at: MarkAt): SVGElement {
  if (style === 'marker') {
    const p = createSVGElement('path', { d: markerPath(at), fill: color });
    p.setAttribute('style', 'mix-blend-mode:multiply');
    return p;
  }
  const pad = at.fontSize * 0.1;
  return createSVGElement('rect', {
    x: at.x - pad, y: at.baseline - at.fontSize * 0.78,
    width: at.width + pad * 2, height: at.fontSize * 0.98, fill: color, rx: at.fontSize * 0.08,
  });
}
