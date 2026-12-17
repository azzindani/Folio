/**
 * Paper grain on a solid rect, computed once per tile instead of per pixel.
 *
 * feTurbulence is the cost of grain: on a full 1080×1350 page at 2× it took
 * 2.9 s of the 3.4 s grain filter in resvg (measured 2026-12-17), every page,
 * every export, and the browser recomputes it on repaint. Over a solid colour
 * the grained result is the same everywhere, so it is drawn on one seamless
 * tile (stitchTiles makes the noise wrap at the tile edge) and the rect is
 * filled with that pattern: 0.27 s for the same page, same tone and spread
 * of specks. Patterns render at device resolution, so the grain stays as fine.
 *
 * Only rects whose grain the tile reproduces take it: an opaque solid fill, no
 * stroke (grain speckles strokes too), and no colour or blur effect applied
 * before the grain in the filter chain.
 */
import type { Effects } from '../schema/types';
import { createSVGElement, defIdFor, appendDefOnce, getOrCreateDefs } from './svg-utils';
import { grainPrimitives } from './effects-renderer';
import { parseColor } from './rect-shadow';

/** Tile edge in user units: far past the grain's scale, small enough to cost nothing. */
export const GRAIN_TILE = 256;

export interface GrainFillInput {
  fill: string | undefined;
  fillOpacity: number | undefined;
  stroked: boolean;
  effects: Effects;
}

/** Whether the rect's grain can move from its filter into a pattern fill. */
export function canTileGrain(i: GrainFillInput): boolean {
  const e = i.effects;
  if (!e.grain || e.grain <= 0 || i.stroked || typeof i.fill !== 'string') return false;
  if ((parseColor(i.fill)?.a ?? 0) < 1 || (i.fillOpacity !== undefined && i.fillOpacity < 1)) return false;
  return !e.blur && !e.motion_blur && !e.duotone && !(e.posterize && e.posterize >= 2)
    && (e.saturate === undefined || e.saturate === 1);
}

/** `url(#…)` of a pattern: `color` with paper grain, one shared tile per colour and strength. */
export function grainFill(svg: SVGSVGElement, color: string, grain: number): string {
  const defs = getOrCreateDefs(svg);
  const key = { color, grain, t: GRAIN_TILE };
  const filterId = defIdFor('gtf', key), patternId = defIdFor('gtp', key);
  const t = String(GRAIN_TILE);
  const filter = createSVGElement('filter', {
    id: filterId, filterUnits: 'userSpaceOnUse', x: '0', y: '0', width: t, height: t,
    'color-interpolation-filters': 'sRGB',
  });
  let n = 0;
  for (const p of grainPrimitives(grain, 'SourceGraphic', () => `g${++n}`).prims) filter.appendChild(p);
  const pattern = createSVGElement('pattern', { id: patternId, patternUnits: 'userSpaceOnUse', x: '0', y: '0', width: t, height: t });
  pattern.appendChild(createSVGElement('rect', { width: t, height: t, fill: color, filter: `url(#${filterId})` }));
  appendDefOnce(defs, filter);
  appendDefOnce(defs, pattern);
  return `url(#${patternId})`;
}
