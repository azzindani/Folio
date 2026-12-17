/**
 * Soft shadows of a plain rectangle, drawn exactly — without a blur filter.
 *
 * A Gaussian-blurred rectangle is separable: its alpha at (x, y) is the product
 * of a horizontal falloff and a vertical one, each a difference of two error
 * functions. Away from the corners one of the two is 1, so the edges are plain
 * gradient strips; only the corners need the product, drawn as tiny images.
 * Same pixels as feDropShadow's blur (within a couple of levels), none of its
 * cost: on a carousel page with stacked sheet shadows the blur filters were
 * 5.5 s of 6.4 s in resvg at 2× (measured 2026-12-17). A gradient × mask form
 * was tried first; resvg gives every mask a full-canvas buffer, 0.12 s each.
 *
 * Only shadows the exact form covers are taken: an opaque solid fill, no
 * stroke, no blur of the shape itself, and a corner radius no larger than the
 * shadow's own blur (where rounding is lost in the softness). The rest stay
 * in the filter (effects-renderer.ts).
 */
import type { Effects, Shadow } from '../schema/types';
import { createSVGElement, defIdFor, appendDefOnce, getOrCreateDefs } from './svg-utils';
import { tinyPngUri } from './tiny-png';

/** Abramowitz–Stegun 7.1.26: |error| < 1.5e-7. */
export function erf(x: number): number {
  const s = x < 0 ? -1 : 1, a = Math.abs(x), t = 1 / (1 + 0.3275911 * a);
  const y = 1 - (((((1.061405429 * t - 1.453152027) * t) + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-a * a);
  return s * y;
}

/** Alpha at t of a [a0, a1] interval blurred with standard deviation s. */
export function falloff(t: number, a0: number, a1: number, s: number): number {
  const k = s * Math.SQRT2;
  return Math.max(0, Math.min(1, 0.5 * (erf((t - a0) / k) - erf((t - a1) / k))));
}

interface Rgba { r: number; g: number; b: number; a: number }

/** #rgb #rgba #rrggbb #rrggbbaa rgb() rgba() — null for anything else (it stays in the filter). */
export function parseColor(c: string): Rgba | null {
  const s = c.trim();
  let m = /^#([0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/i.exec(s);
  if (m) {
    let h = m[1] ?? '';
    if (h.length <= 4) h = h.split('').map(ch => ch + ch).join('');
    const n = (i: number): number => parseInt(h.slice(i, i + 2), 16);
    return { r: n(0), g: n(2), b: n(4), a: h.length === 8 ? n(6) / 255 : 1 };
  }
  m = /^rgba?\(\s*([\d.]+)[\s,]+([\d.]+)[\s,]+([\d.]+)(?:[\s,/]+([\d.]+%?))?\s*\)$/i.exec(s);
  if (!m) return null;
  const al = m[4] === undefined ? 1 : m[4].endsWith('%') ? parseFloat(m[4]) / 100 : parseFloat(m[4]);
  return { r: Number(m[1]), g: Number(m[2]), b: Number(m[3]), a: Math.max(0, Math.min(1, al)) };
}

/** Gradient stops sampling the falloff of [a0, a1] over [a0 − 3s, a1 + 3s]. */
function stops(a0: number, a1: number, s: number): { at: number; v: number }[] {
  const lo = a0 - 3 * s, hi = a1 + 3 * s, span = hi - lo;
  const pts = new Set<number>([lo, hi]);
  const step = Math.min(s / 2, span / 48);
  const zone = (c: number): void => { for (let p = c - 3 * s; p <= c + 3 * s + 1e-9; p += step) pts.add(Math.min(hi, Math.max(lo, p))); };
  if (a1 - a0 < 6 * s) { for (let p = lo; p <= hi + 1e-9; p += step) pts.add(Math.min(hi, p)); } else { zone(a0); zone(a1); }
  return [...pts].sort((p, q) => p - q).map(p => ({ at: (p - lo) / span, v: falloff(p, a0, a1, s) }));
}

const n4 = (v: number): string => String(Number(v.toFixed(4)));

export interface RectShadowInput {
  fill: string | undefined;
  fillOpacity: number | undefined;
  stroked: boolean;
  radius: unknown;
  effects: Effects;
}

/** Which shadows the exact form can draw; the rest go to the filter. */
export function splitRectShadows(i: RectShadowInput): { exact: Shadow[]; rest: Shadow[] } {
  const all = i.effects.shadows ?? [];
  const fillOk = typeof i.fill === 'string' && (parseColor(i.fill)?.a ?? 0) >= 1 && (i.fillOpacity === undefined || i.fillOpacity >= 1);
  const shapeOk = fillOk && !i.stroked && !i.effects.blur && !i.effects.motion_blur
    && (i.radius === undefined || typeof i.radius === 'number');
  if (!shapeOk) return { exact: [], rest: all };
  const r = typeof i.radius === 'number' ? i.radius : 0;
  const exact: Shadow[] = [], rest: Shadow[] = [];
  for (const sh of all) (parseColor(sh.color) && r <= Math.max(0, sh.blur / 2) ? exact : rest).push(sh);
  return { exact, rest };
}

/** A run of one axis: an edge (falloff varies) or the middle (falloff ≈ 1, > 3σ from both edges). */
interface Zone { a: number; b: number; mid: boolean }

function zones(e0: number, e1: number, s: number): Zone[] {
  const lo = e0 - 3 * s, hi = e1 + 3 * s;
  if (e1 - e0 <= 6 * s) return [{ a: lo, b: hi, mid: false }];
  return [{ a: lo, b: e0 + 3 * s, mid: false }, { a: e0 + 3 * s, b: e1 - 3 * s, mid: true }, { a: e1 - 3 * s, b: hi, mid: false }];
}

/** Samples per image axis: σ/3 apart (the falloff is smooth; bicubic scaling fills in), capped. */
const samples = (len: number, s: number): number => Math.max(2, Math.min(64, Math.ceil(len / (s / 3))));

/**
 * One <g> per shadow, in paint order (the first listed shadow painted last,
 * nearest the shape — as feDropShadow stacks them). Each shadow is a 9-patch:
 * a solid middle, edge strips filled with the exact 1-D falloff as a gradient,
 * and corners (where both falloffs vary) as tiny images of their product.
 * No mask and no filter: resvg gives each of those a full-canvas buffer.
 */
export function drawRectShadows(svg: SVGSVGElement, box: { x: number; y: number; w: number; h: number }, shadows: Shadow[]): SVGElement[] {
  const defs = getOrCreateDefs(svg);
  return [...shadows].reverse().map(sh => {
    const c = parseColor(sh.color) ?? { r: 0, g: 0, b: 0, a: 0 };
    const sp = sh.spread ?? 0;
    const x0 = box.x + sh.x - sp, x1 = box.x + box.w + sh.x + sp;
    const y0 = box.y + sh.y - sp, y1 = box.y + box.h + sh.y + sp;
    const rgb = `rgb(${c.r},${c.g},${c.b})`;
    const s = sh.blur / 2;
    const rect = (a: Record<string, string>): SVGElement => createSVGElement('rect', a);
    if (s < 0.25) return rect({ x: n4(x0), y: n4(y0), width: n4(x1 - x0), height: n4(y1 - y0), fill: rgb, 'fill-opacity': n4(c.a) });
    const g = createSVGElement('g', {});
    const grad = (axis: 'x' | 'y'): string => {
      const [e0, e1] = axis === 'x' ? [x0, x1] : [y0, y1];
      const id = defIdFor(`rs${axis}`, { e0, e1, s, rgb, a: c.a });
      const ends = axis === 'x' ? { x1: n4(e0 - 3 * s), y1: '0', x2: n4(e1 + 3 * s), y2: '0' } : { x1: '0', y1: n4(e0 - 3 * s), x2: '0', y2: n4(e1 + 3 * s) };
      const el = createSVGElement('linearGradient', { id, gradientUnits: 'userSpaceOnUse', ...ends });
      for (const st of stops(e0, e1, s)) el.appendChild(createSVGElement('stop', { offset: n4(st.at), 'stop-color': rgb, 'stop-opacity': n4(c.a * st.v) }));
      appendDefOnce(defs, el);
      return `url(#${id})`;
    };
    for (const zy of zones(y0, y1, s)) {
      for (const zx of zones(x0, x1, s)) {
        const at = { x: n4(zx.a), y: n4(zy.a), width: n4(zx.b - zx.a), height: n4(zy.b - zy.a) };
        if (zx.mid && zy.mid) g.appendChild(rect({ ...at, fill: rgb, 'fill-opacity': n4(c.a) }));
        else if (zx.mid) g.appendChild(rect({ ...at, fill: grad('y') }));
        else if (zy.mid) g.appendChild(rect({ ...at, fill: grad('x') }));
        else g.appendChild(cornerImage(at, zx, zy, { x0, x1, y0, y1, s }, c));
      }
    }
    return g;
  });
}

/** A corner (or a whole small shadow) as an image of the two falloffs' product. */
function cornerImage(at: Record<string, string>, zx: Zone, zy: Zone, e: { x0: number; x1: number; y0: number; y1: number; s: number }, c: Rgba): SVGElement {
  const nx = samples(zx.b - zx.a, e.s), ny = samples(zy.b - zy.a, e.s);
  const fx = Array.from({ length: nx }, (_, i) => falloff(zx.a + ((i + 0.5) * (zx.b - zx.a)) / nx, e.x0, e.x1, e.s));
  const px = new Uint8Array(nx * ny * 4);
  for (let j = 0; j < ny; j++) {
    const fy = falloff(zy.a + ((j + 0.5) * (zy.b - zy.a)) / ny, e.y0, e.y1, e.s);
    for (let i = 0; i < nx; i++) {
      const o = (j * nx + i) * 4;
      px[o] = c.r; px[o + 1] = c.g; px[o + 2] = c.b;
      px[o + 3] = Math.round(255 * c.a * (fx[i] ?? 0) * fy);
    }
  }
  return createSVGElement('image', { ...at, href: tinyPngUri(nx, ny, px), preserveAspectRatio: 'none' });
}
