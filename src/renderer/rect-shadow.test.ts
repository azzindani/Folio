import { describe, it, expect } from 'vitest';
import { Resvg } from '@resvg/resvg-js';
import { erf, falloff, parseColor, splitRectShadows, drawRectShadows } from './rect-shadow';
import { renderLayer } from './renderer';
import { createSVGRoot } from './svg-utils';
import { setResvgRaster, rasterizedByResvg } from './render-context';
import type { RectLayer, Shadow } from '../schema/types';

const SVG_NS = 'http://www.w3.org/2000/svg';
const sh = (o: Partial<Shadow> = {}): Shadow => ({ x: 0, y: 6, blur: 20, color: 'rgba(0,0,0,0.3)', ...o });

describe('erf / falloff', () => {
  it('matches known erf values', () => {
    expect(erf(0)).toBeCloseTo(0, 6);
    expect(erf(0.5)).toBeCloseTo(0.5204999, 6);
    expect(erf(1)).toBeCloseTo(0.8427008, 6);
    expect(erf(-1)).toBeCloseTo(-0.8427008, 6);
    expect(erf(3)).toBeCloseTo(0.9999779, 6);
  });

  it('is half at an edge, full inside, zero far outside', () => {
    expect(falloff(0, 0, 1000, 10)).toBeCloseTo(0.5, 6);
    expect(falloff(500, 0, 1000, 10)).toBeCloseTo(1, 6);
    expect(falloff(-60, 0, 1000, 10)).toBeLessThan(1e-6);
  });
});

describe('parseColor', () => {
  it('reads hex and rgb forms', () => {
    expect(parseColor('#000')).toEqual({ r: 0, g: 0, b: 0, a: 1 });
    expect(parseColor('#11223380')?.a).toBeCloseTo(128 / 255, 4);
    expect(parseColor('rgba(10, 20, 30, 0.25)')).toEqual({ r: 10, g: 20, b: 30, a: 0.25 });
    expect(parseColor('rgb(10 20 30 / 50%)')?.a).toBe(0.5);
  });

  it('rejects what it cannot read', () => {
    expect(parseColor('$shadow')).toBeNull();
    expect(parseColor('var(--x)')).toBeNull();
  });
});

describe('splitRectShadows', () => {
  const base = { fill: '#FFFFFF', fillOpacity: undefined, stroked: false, radius: 4, effects: { shadows: [sh()] } };

  it('takes shadows of an opaque, unstroked, softly rounded rect', () => {
    expect(splitRectShadows(base).exact).toHaveLength(1);
  });

  it('leaves the filter path for anything the exact form does not cover', () => {
    expect(splitRectShadows({ ...base, fill: 'rgba(255,255,255,0.5)' }).exact).toHaveLength(0);
    expect(splitRectShadows({ ...base, fillOpacity: 0.9 }).exact).toHaveLength(0);
    expect(splitRectShadows({ ...base, fill: 'url(#g)' }).exact).toHaveLength(0);
    expect(splitRectShadows({ ...base, stroked: true }).exact).toHaveLength(0);
    expect(splitRectShadows({ ...base, radius: [4, 4, 0, 0] }).exact).toHaveLength(0);
    expect(splitRectShadows({ ...base, effects: { shadows: [sh()], blur: 2 } }).exact).toHaveLength(0);
  });

  it('splits per shadow: a hard shadow on a rounded rect stays in the filter', () => {
    const r = splitRectShadows({ ...base, radius: 12, effects: { shadows: [sh({ blur: 40 }), sh({ blur: 4 })] } });
    expect(r.exact).toHaveLength(1);
    expect(r.rest).toHaveLength(1);
  });
});

describe('drawRectShadows', () => {
  it('emits one 9-patch per shadow — no mask, no filter — last listed first', () => {
    const svg = document.createElementNS(SVG_NS, 'svg') as SVGSVGElement;
    const els = drawRectShadows(svg, { x: 0, y: 0, w: 200, h: 120 }, [sh({ color: '#ff0000' }), sh({ color: '#0000ff' })]);
    expect(els).toHaveLength(2);
    const [blue] = els;
    expect(blue?.children).toHaveLength(9);
    expect(blue?.querySelectorAll('image')).toHaveLength(4);
    expect(blue?.querySelector('rect:not([fill^="url"])')?.getAttribute('fill')).toBe('rgb(0,0,255)');
    expect(svg.querySelector('mask, filter')).toBeNull();
    expect(blue?.querySelector('image')?.getAttribute('href')).toMatch(/^data:image\/png;base64,/);
  });

  it('draws a shadow too small for a middle as images only', () => {
    const svg = document.createElementNS(SVG_NS, 'svg') as SVGSVGElement;
    const [el] = drawRectShadows(svg, { x: 0, y: 0, w: 20, h: 300 }, [sh({ blur: 20 })]);
    expect(el?.children).toHaveLength(3);
    expect(el?.querySelectorAll('image')).toHaveLength(2);
  });

  it('draws a hard shadow as a plain rect', () => {
    const svg = document.createElementNS(SVG_NS, 'svg') as SVGSVGElement;
    const [el] = drawRectShadows(svg, { x: 10, y: 10, w: 20, h: 20 }, [sh({ blur: 0, x: 4, y: 4, color: 'rgba(0,0,0,0.5)' })]);
    expect(el?.getAttribute('x')).toBe('14');
    expect(el?.getAttribute('fill-opacity')).toBe('0.5');
    expect(svg.querySelector('linearGradient')).toBeNull();
  });
});

describe('renderLayer rect — exact shadows', () => {
  it('detects the DOM shim (tests, server) as a resvg raster', () => {
    expect(rasterizedByResvg()).toBe(true);
  });

  const rect = (o: Partial<RectLayer> = {}): RectLayer => ({
    id: 'card', type: 'rect', z: 0, x: 40, y: 40, width: 120, height: 80, fill: { type: 'solid', color: '#FFFFFF' }, radius: 6,
    effects: { shadows: [sh()] }, ...o,
  } as RectLayer);

  it('wraps shape + shadow in a layer group and drops the blur filter', () => {
    const svg = createSVGRoot(240, 200);
    const g = renderLayer(rect({ rotation: 10, opacity: 0.8 }), svg);
    expect(g.tagName).toBe('g');
    expect(g.getAttribute('data-layer-id')).toBe('card');
    expect(g.getAttribute('transform')).toContain('rotate(10');
    expect(g.getAttribute('opacity')).toBe('0.8');
    expect(svg.querySelector('feDropShadow')).toBeNull();
    const shape = g.lastElementChild;
    expect(shape?.getAttribute('transform')).toBeNull();
    expect(g.firstElementChild?.tagName).toBe('g');
    expect(svg.querySelector('mask')).toBeNull();
  });

  it('keeps the filter for a translucent rect', () => {
    const svg = createSVGRoot(240, 200);
    const el = renderLayer(rect({ fill: { type: 'solid', color: '#FFFFFF', opacity: 0.6 } }), svg);
    expect(el.getAttribute('filter')).toMatch(/^url\(#fx-/);
  });

  it.each([
    ['upright', {}],
    ['rotated, off the pixel grid', { rotation: 7, x: 40.3, y: 39.7 }],
  ] as [string, Partial<RectLayer>][])('paints within a few levels of the blur filter it replaces — %s', (_name, o) => {
    const draw = (exact: boolean): Uint8Array => {
      const svg = createSVGRoot(240, 200);
      const bg = document.createElementNS(SVG_NS, 'rect');
      for (const [k, v] of Object.entries({ width: '240', height: '200', fill: '#E8E4DC' })) bg.setAttribute(k, v);
      svg.appendChild(bg);
      // A translucent fill (0.999) forces the filter path for the reference render.
      svg.appendChild(renderLayer(rect({ ...o, ...(exact ? {} : { fill: { type: 'solid', color: '#FFFFFF', opacity: 0.999 } }) }), svg));
      return new Resvg(new XMLSerializer().serializeToString(svg), { fitTo: { mode: 'zoom', value: 2 } }).render().pixels;
    };
    const a = draw(true), b = draw(false);
    let max = 0, sum = 0;
    for (let i = 0; i < a.length; i++) { const d = Math.abs((a[i] ?? 0) - (b[i] ?? 0)); max = Math.max(max, d); sum += d; }
    expect(sum / a.length).toBeLessThan(0.5);
    expect(max).toBeLessThanOrEqual(8);
  });

  it('a shadow larger than its rect matches the analytic falloff (no middle: corner images only)', () => {
    const svg = createSVGRoot(240, 200);
    const layer = rect({ x: 100, y: 80, width: 18, height: 30, radius: 0, effects: { shadows: [sh({ x: 0, y: 0, blur: 24, color: 'rgba(0,0,0,0.5)' })] } });
    svg.appendChild(renderLayer(layer, svg));
    const img = new Resvg(new XMLSerializer().serializeToString(svg), { background: '#ffffff' }).render();
    const at = (px: number, py: number): number => img.pixels[(py * img.width + px) * 4] ?? 0;
    for (const [px, py] of [[124, 95], [136, 95], [109, 118], [124, 118], [92, 72]] as [number, number][]) {
      const a = 0.5 * falloff(px + 0.5, 100, 118, 12) * falloff(py + 0.5, 80, 110, 12);
      expect(Math.abs(at(px, py) - 255 * (1 - a))).toBeLessThanOrEqual(2);
    }
  });

  it('leaves the shadow to the blur filter where a browser paints the SVG', () => {
    setResvgRaster(false);
    try {
      const svg = createSVGRoot(240, 200);
      const el = renderLayer(rect(), svg);
      expect(el.getAttribute('filter')).toMatch(/^url\(#fx-/);
      expect(svg.querySelector('feDropShadow')).not.toBeNull();
      expect(svg.querySelector('image')).toBeNull();
    } finally {
      setResvgRaster(null);
    }
  });
});
