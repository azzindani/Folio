import type { Effects, Duotone } from '../schema/types';
import { createSVGElement, defIdFor, appendDefOnce, getOrCreateDefs } from './svg-utils';

// sRGB luminance weights — route color → grayscale for duotone/grain.
const LUMA = '0.2126 0.7152 0.0722 0 0 0.2126 0.7152 0.0722 0 0 0.2126 0.7152 0.0722 0 0 0 0 0 1 0';

function hexToRgb01(hex: string): [number, number, number] {
  const m = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(hex.trim());
  if (!m) return [0.5, 0.5, 0.5];
  let h = m[1];
  if (h.length === 3) h = h.split('').map(c => c + c).join('');
  return [parseInt(h.slice(0, 2), 16) / 255, parseInt(h.slice(2, 4), 16) / 255, parseInt(h.slice(4, 6), 16) / 255];
}

const fx = (v: number): string => String(Number(v.toFixed(2)));

/** A smear's filter region: its box grown by half the travel each way, plus the usual 40% for shadows. */
function smearBox(mb: NonNullable<Effects['motion_blur']>): Record<string, string> {
  const px = Math.abs(mb.dx) / 2 + 0.4 * mb.box.width, py = Math.abs(mb.dy) / 2 + 0.4 * mb.box.height;
  return { x: fx(mb.box.x - px), y: fx(mb.box.y - py), width: fx(mb.box.width + 2 * px), height: fx(mb.box.height + 2 * py) };
}

function feFunc(tag: 'feFuncR' | 'feFuncG' | 'feFuncB', type: string, tableValues: string): SVGElement {
  return createSVGElement(tag, { type, tableValues });
}

/** The layer box a filter region is sized against (unknown sizes fall back to the 40% margin). */
export interface EffectBox { width?: unknown; height?: unknown; stroke?: unknown }

/**
 * How far, in px, the filtered result can reach past the layer: a shadow by its
 * offset + 3σ (+ spread), a blur by 3σ. Grain and colour work stay inside, so
 * they only keep a small margin for strokes and anti-aliasing.
 */
export function effectReach(effects: Effects, strokeWidth = 0): number {
  let reach = 4 + Math.max(0, strokeWidth);
  if (effects.blur) reach = Math.max(reach, 3 * Number(effects.blur) + strokeWidth);
  for (const sh of effects.shadows ?? []) {
    reach = Math.max(reach, Math.max(Math.abs(sh.x), Math.abs(sh.y)) + 1.5 * sh.blur + (sh.spread ?? 0) + strokeWidth + 2);
  }
  return reach;
}

/**
 * The filter region as fractions of the bounding box. The fixed -40%/180%
 * box made a full-page paper grain compute 3.2× the page's pixels — the
 * single biggest raster cost measured (2026-12-17).
 */
function fitRegion(effects: Effects, box?: EffectBox): Record<string, string> {
  const w = Number(box?.width), h = Number(box?.height);
  if (!(w > 0) || !(h > 0)) return { x: '-40%', y: '-40%', width: '180%', height: '180%' };
  const sw = typeof box?.stroke === 'object' && box.stroke !== null ? Number((box.stroke as { width?: unknown }).width) || 0 : 0;
  const r = effectReach(effects, sw);
  const px = Math.min(0.4, r / w), py = Math.min(0.4, r / h);
  const pct = (v: number): string => `${Number((v * 100).toFixed(3))}%`;
  return { x: pct(-px), y: pct(-py), width: pct(1 + 2 * px), height: pct(1 + 2 * py) };
}

export function applyEffects(
  element: SVGElement,
  effects: Effects,
  svg: SVGSVGElement,
  box?: EffectBox,
): void {
  const defs = getOrCreateDefs(svg);
  const prims: SVGElement[] = [];
  let cur = 'SourceGraphic';
  let n = 0;
  // Append a primitive that consumes `cur` and (optionally) names its output.
  const step = (el: SVGElement, named = true): void => {
    el.setAttribute('in', cur);
    if (named) { const r = `e${++n}`; el.setAttribute('result', r); cur = r; }
    prims.push(el);
  };

  // 1. Saturation (0 = grayscale, >1 = punchy).
  if (effects.saturate !== undefined && effects.saturate !== 1) {
    step(createSVGElement('feColorMatrix', { type: 'saturate', values: String(Math.max(0, effects.saturate)) }));
  }

  // 2. Duotone — luminance → two-color ramp.
  if (effects.duotone) {
    step(createSVGElement('feColorMatrix', { type: 'matrix', values: LUMA }));
    const d: Duotone = effects.duotone;
    const [sr, sg, sb] = hexToRgb01(d.shadow);
    const [hr, hg, hb] = hexToRgb01(d.highlight);
    const ct = createSVGElement('feComponentTransfer', {});
    ct.appendChild(feFunc('feFuncR', 'table', `${sr.toFixed(3)} ${hr.toFixed(3)}`));
    ct.appendChild(feFunc('feFuncG', 'table', `${sg.toFixed(3)} ${hg.toFixed(3)}`));
    ct.appendChild(feFunc('feFuncB', 'table', `${sb.toFixed(3)} ${hb.toFixed(3)}`));
    step(ct);
  }

  // 3. Posterize — quantize each channel to N tonal levels.
  if (effects.posterize && effects.posterize >= 2) {
    const lv = Math.min(8, Math.round(effects.posterize));
    const tv = Array.from({ length: lv }, (_, i) => (i / (lv - 1)).toFixed(3)).join(' ');
    const ct = createSVGElement('feComponentTransfer', {});
    ct.appendChild(feFunc('feFuncR', 'discrete', tv));
    ct.appendChild(feFunc('feFuncG', 'discrete', tv));
    ct.appendChild(feFunc('feFuncB', 'discrete', tv));
    step(ct);
  }

  // 4. Foreground blur.
  if (effects.blur) {
    step(createSVGElement('feGaussianBlur', { stdDeviation: effects.blur }));
  }

  // 5. Film/paper grain — speckle the styled graphic, clipped to its alpha.
  // The noise is CENTRED: dark specks where it sits above its mean, light ones
  // below, so the surface keeps its tone. (The old mask summed all three noise
  // channels, ~1.5 on average, and darkened the layer by ~75%·k: grain 0.6 on
  // paper came out mid-grey.) Measured on #EEE9DF: k 0.3 → ±5/255, k 1 → ±17.
  if (effects.grain && effects.grain > 0) {
    const g = grainPrimitives(effects.grain, cur, () => `e${++n}`);
    prims.push(...g.prims);
    cur = g.out;
  }

  // 6. Drop shadows (stacked, cast from the styled graphic).
  if (effects.shadows?.length) {
    for (const shadow of effects.shadows) {
      if (shadow.spread && shadow.spread > 0) {
        const r = `e${++n}`;
        prims.push(createSVGElement('feMorphology', { in: 'SourceAlpha', operator: 'dilate', radius: shadow.spread, result: 'spread' }));
        prims.push(createSVGElement('feGaussianBlur', { in: 'spread', stdDeviation: shadow.blur / 2, result: 'blurred' }));
        prims.push(createSVGElement('feOffset', { in: 'blurred', dx: shadow.x, dy: shadow.y, result: 'offset' }));
        prims.push(createSVGElement('feFlood', { 'flood-color': shadow.color, 'flood-opacity': '1', result: 'color' }));
        prims.push(createSVGElement('feComposite', { in: 'color', in2: 'offset', operator: 'in', result: 'shadow' }));
        const merge = createSVGElement('feMerge', { result: r });
        merge.appendChild(createSVGElement('feMergeNode', { in: 'shadow' }));
        merge.appendChild(createSVGElement('feMergeNode', { in: cur }));
        prims.push(merge);
        cur = r;
      } else {
        const ds = createSVGElement('feDropShadow', {
          dx: shadow.x, dy: shadow.y, stdDeviation: shadow.blur / 2,
          'flood-color': shadow.color, 'flood-opacity': '1',
        });
        step(ds);
      }
    }
  }

  // 7. Motion blur — the styled graphic at N points along its travel over the
  // shutter, averaged in premultiplied colour: the exact mean of N sub-frames
  // of a move (export/motion-blur.ts). Averaged pairwise, ½ + ½ per level:
  // resvg keeps each result in 8 bits, and 24 sums of 1/24 came to 94%.
  const mb = effects.motion_blur;
  if (mb && mb.samples >= 2) {
    const src = cur;
    let level = Array.from({ length: mb.samples }, (_, i) => {
      const f = i / (mb.samples - 1) - 0.5;
      prims.push(createSVGElement('feOffset', { in: src, dx: fx(mb.dx * f), dy: fx(mb.dy * f), result: `mb${i}` }));
      return `mb${i}`;
    });
    while (level.length > 1) {
      const next: string[] = [];
      for (let i = 0; i + 1 < level.length; i += 2) {
        const r = `e${++n}`;
        prims.push(createSVGElement('feComposite', { in: level[i] ?? '', in2: level[i + 1] ?? '', operator: 'arithmetic', k1: '0', k2: '0.5', k3: '0.5', k4: '0', result: r }));
        next.push(r);
      }
      level = next;
    }
    cur = level[0] ?? src;
    // Past the copy cap the copies stand apart; a blur the length of one gap, along the travel, closes them.
    const gx = Math.abs(mb.dx) / (mb.samples - 1), gy = Math.abs(mb.dy) / (mb.samples - 1);
    if (Math.hypot(gx, gy) > 3) step(createSVGElement('feGaussianBlur', { stdDeviation: `${fx(gx / 2)} ${fx(gy / 2)}` }));
  }

  if (prims.length > 0) {
    // A smear reaches past the usual margin: its region is measured in the layer's own units.
    const region = mb && mb.samples >= 2
      ? { filterUnits: 'userSpaceOnUse', ...smearBox(mb) }
      : fitRegion(effects, box);
    // Same effects on a different-sized layer need a different region → its own filter id.
    const filterId = defIdFor('fx', { effects, region });
    const filter = createSVGElement('filter', {
      id: filterId, ...region,
      'color-interpolation-filters': 'sRGB',
    });
    for (const prim of prims) filter.appendChild(prim);
    appendDefOnce(defs, filter);
    element.setAttribute('filter', `url(#${filterId})`);
  }

  if (effects.opacity !== undefined) {
    element.setAttribute('opacity', String(effects.opacity));
  }

  if (effects.blend_mode) {
    element.style.mixBlendMode = effects.blend_mode;
  }

  // Glassmorphism — only honored in HTML/live contexts (no SVG backdrop in resvg).
  if (effects.backdrop_blur) {
    element.style.backdropFilter = `blur(${effects.backdrop_blur}px)`;
    (element.style as CSSStyleDeclaration & { webkitBackdropFilter?: string }).webkitBackdropFilter = `blur(${effects.backdrop_blur}px)`;
  }
}

/**
 * Paper grain as filter primitives over `input`: centred noise, dark specks
 * multiplied and light ones screened, clipped to the input's alpha. `name`
 * hands out result names; the last one is returned as `out`.
 */
export function grainPrimitives(grain: number, input: string, name: () => string): { prims: SVGElement[]; out: string } {
  const k = Math.min(1, grain).toFixed(3);
  const half = (Math.min(1, grain) / 2).toFixed(3);
  const prims: SVGElement[] = [createSVGElement('feTurbulence', {
    type: 'fractalNoise', baseFrequency: '0.9', numOctaves: '2', stitchTiles: 'stitch', result: 'grainRaw',
  })];
  let cur = input;
  const speck = (rgb: string, alphaRow: string, mode: 'multiply' | 'screen'): void => {
    const tag = mode === 'multiply' ? 'grainD' : 'grainL';
    prims.push(createSVGElement('feColorMatrix', { in: 'grainRaw', type: 'matrix', values: `${rgb} ${alphaRow}`, result: `${tag}A` }));
    prims.push(createSVGElement('feComposite', { in: `${tag}A`, in2: cur, operator: 'in', result: `${tag}C` }));
    const r = name();
    prims.push(createSVGElement('feBlend', { in: cur, in2: `${tag}C`, mode, result: r }));
    cur = r;
  };
  speck('0 0 0 0 0  0 0 0 0 0  0 0 0 0 0', `${k} 0 0 0 -${half}`, 'multiply');
  speck('0 0 0 0 1  0 0 0 0 1  0 0 0 0 1', `-${k} 0 0 0 ${half}`, 'screen');
  return { prims, out: cur };
}
