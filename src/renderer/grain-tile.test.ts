import { describe, it, expect } from 'vitest';
import { Resvg } from '@resvg/resvg-js';
import { canTileGrain, grainFill, GRAIN_TILE } from './grain-tile';
import { renderLayer } from './renderer';
import { createSVGRoot } from './svg-utils';
import type { RectLayer } from '../schema/types';

const base = { fill: '#EEE9DF', fillOpacity: undefined, stroked: false, effects: { grain: 0.22 } };

describe('canTileGrain', () => {
  it('takes grain on an opaque solid rect', () => {
    expect(canTileGrain(base)).toBe(true);
    expect(canTileGrain({ ...base, effects: { grain: 0.3, shadows: [{ x: 0, y: 4, blur: 8, color: '#000' }], blend_mode: 'multiply' } })).toBe(true);
  });

  it('leaves anything the tile does not reproduce in the filter', () => {
    expect(canTileGrain({ ...base, effects: {} })).toBe(false);
    expect(canTileGrain({ ...base, stroked: true })).toBe(false);
    expect(canTileGrain({ ...base, fill: 'url(#lg)' })).toBe(false);
    expect(canTileGrain({ ...base, fill: '#EEE9DF80' })).toBe(false);
    expect(canTileGrain({ ...base, fillOpacity: 0.5 })).toBe(false);
    for (const e of [{ blur: 2 }, { duotone: { shadow: '#000', highlight: '#fff' } }, { posterize: 4 }, { saturate: 0 }]) {
      expect(canTileGrain({ ...base, effects: { grain: 0.2, ...e } })).toBe(false);
    }
  });
});

describe('grainFill', () => {
  it('shares one tile per colour and strength', () => {
    const svg = createSVGRoot(100, 100);
    const a = grainFill(svg, '#EEE9DF', 0.22), b = grainFill(svg, '#EEE9DF', 0.22);
    expect(a).toBe(b);
    expect(grainFill(svg, '#000000', 0.22)).not.toBe(a);
    expect(svg.querySelectorAll('pattern')).toHaveLength(2);
    const t = svg.querySelector('pattern');
    expect(t?.getAttribute('width')).toBe(String(GRAIN_TILE));
    expect(svg.querySelector('feTurbulence')?.getAttribute('stitchTiles')).toBe('stitch');
  });
});

describe('renderLayer rect — tiled grain', () => {
  const paper = (o: Partial<RectLayer> = {}): RectLayer => ({
    id: 'bg', type: 'rect', z: 0, x: 0, y: 0, width: 600, height: 400,
    fill: { type: 'solid', color: '#EEE9DF' }, effects: { grain: 0.22 }, ...o,
  } as RectLayer);

  it('fills with the grain pattern and drops the filter', () => {
    const svg = createSVGRoot(600, 400);
    const el = renderLayer(paper(), svg);
    expect(el.getAttribute('fill')).toMatch(/^url\(#gtp-/);
    expect(el.getAttribute('filter')).toBeNull();
  });

  it('keeps the filter for an animated rect', () => {
    const svg = createSVGRoot(600, 400);
    const el = renderLayer(paper({ animation: { enter: { type: 'fade_in' } } } as Partial<RectLayer>), svg);
    expect(el.getAttribute('filter')).toMatch(/^url\(#fx-/);
  });

  it('keeps the tone and the grain strength of the filter it replaces', () => {
    const stats = (tiled: boolean): [number, number] => {
      const svg = createSVGRoot(600, 400);
      // A hairline stroke in the fill colour keeps the reference on the filter path.
      svg.appendChild(renderLayer(paper(tiled ? {} : { stroke: { color: '#EEE9DF', width: 0.001 } }), svg));
      const px = new Resvg(new XMLSerializer().serializeToString(svg), { fitTo: { mode: 'zoom', value: 2 } }).render().pixels;
      let s = 0, s2 = 0, n = 0;
      for (let i = 4000; i < px.length - 4000; i += 4) { s += px[i] ?? 0; s2 += (px[i] ?? 0) ** 2; n++; }
      const m = s / n;
      return [m, Math.sqrt(s2 / n - m * m)];
    };
    const [m1, sd1] = stats(true), [m0, sd0] = stats(false);
    expect(Math.abs(m1 - m0)).toBeLessThan(0.3);
    expect(sd0).toBeGreaterThan(0.5);
    expect(Math.abs(sd1 - sd0) / sd0).toBeLessThan(0.1);
  });
});
