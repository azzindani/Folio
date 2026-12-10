import { describe, it, expect } from 'vitest';
import { Resvg } from '@resvg/resvg-js';
import { applyEffects } from './effects-renderer';

const SVG_NS = 'http://www.w3.org/2000/svg';

function makeSvg(): SVGSVGElement {
  return document.createElementNS(SVG_NS, 'svg') as SVGSVGElement;
}
function makeEl(): SVGElement {
  return document.createElementNS(SVG_NS, 'rect') as SVGElement;
}

describe('applyEffects — shadow', () => {
  it('adds feDropShadow filter for single shadow', () => {
    const svg = makeSvg();
    const el = makeEl();
    applyEffects(el, { shadows: [{ x: 2, y: 4, blur: 8, color: '#000' }] }, svg);
    expect(el.getAttribute('filter')).toMatch(/^url\(#fx-/);
    expect(svg.querySelector('feDropShadow')).not.toBeNull();
  });

  it('adds multiple feDropShadow primitives for multiple shadows', () => {
    const svg = makeSvg();
    const el = makeEl();
    applyEffects(el, {
      shadows: [
        { x: 1, y: 1, blur: 4, color: '#000' },
        { x: 4, y: 4, blur: 12, color: 'rgba(0,0,0,0.5)' },
      ],
    }, svg);
    expect(svg.querySelectorAll('feDropShadow').length).toBe(2);
  });

  it('sets shadow dx/dy/stdDeviation from shadow properties', () => {
    const svg = makeSvg();
    const el = makeEl();
    applyEffects(el, { shadows: [{ x: 3, y: 6, blur: 10, color: '#f00' }] }, svg);
    const shadow = svg.querySelector('feDropShadow')!;
    expect(shadow.getAttribute('dx')).toBe('3');
    expect(shadow.getAttribute('dy')).toBe('6');
    expect(shadow.getAttribute('stdDeviation')).toBe('5'); // blur/2
    expect(shadow.getAttribute('flood-color')).toBe('#f00');
  });
});

describe('applyEffects — blur', () => {
  it('adds feGaussianBlur filter when blur is set', () => {
    const svg = makeSvg();
    const el = makeEl();
    applyEffects(el, { blur: 6 }, svg);
    expect(el.getAttribute('filter')).toMatch(/^url\(#fx-/);
    const blur = svg.querySelector('feGaussianBlur')!;
    expect(blur.getAttribute('stdDeviation')).toBe('6');
  });

  it('combines shadow and blur in the same filter', () => {
    const svg = makeSvg();
    const el = makeEl();
    applyEffects(el, { shadows: [{ x: 0, y: 2, blur: 4, color: '#000' }], blur: 3 }, svg);
    expect(svg.querySelectorAll('filter').length).toBe(1);
    expect(svg.querySelector('feDropShadow')).not.toBeNull();
    expect(svg.querySelector('feGaussianBlur')).not.toBeNull();
  });
});

describe('applyEffects — opacity', () => {
  it('sets opacity attribute on element', () => {
    const svg = makeSvg();
    const el = makeEl();
    applyEffects(el, { opacity: 0.4 }, svg);
    expect(el.getAttribute('opacity')).toBe('0.4');
  });

  it('does not set opacity attribute when undefined', () => {
    const svg = makeSvg();
    const el = makeEl();
    applyEffects(el, { blur: 2 }, svg);
    expect(el.getAttribute('opacity')).toBeNull();
  });
});

describe('applyEffects — blend_mode', () => {
  it('sets mixBlendMode CSS style', () => {
    const svg = makeSvg();
    const el = makeEl();
    applyEffects(el, { blend_mode: 'multiply' }, svg);
    expect((el as unknown as HTMLElement).style.mixBlendMode).toBe('multiply');
  });
});

describe('applyEffects — shadow with spread', () => {
  it('uses feMorphology+feGaussianBlur+feOffset decomposition when spread > 0', () => {
    const svg = makeSvg();
    const el = makeEl();
    applyEffects(el, { shadows: [{ x: 2, y: 4, blur: 8, color: '#000', spread: 4 }] }, svg);
    expect(el.getAttribute('filter')).toMatch(/^url\(#fx-/);
    expect(svg.querySelector('feMorphology')).not.toBeNull();
    expect(svg.querySelector('feGaussianBlur')).not.toBeNull();
    expect(svg.querySelector('feOffset')).not.toBeNull();
    expect(svg.querySelector('feFlood')).not.toBeNull();
    expect(svg.querySelector('feComposite')).not.toBeNull();
    expect(svg.querySelector('feMerge')).not.toBeNull();
  });

  it('feMorphology has correct dilate radius', () => {
    const svg = makeSvg();
    applyEffects(makeEl(), { shadows: [{ x: 0, y: 0, blur: 4, color: '#f00', spread: 6 }] }, svg);
    const morph = svg.querySelector('feMorphology')!;
    expect(morph.getAttribute('operator')).toBe('dilate');
    expect(morph.getAttribute('radius')).toBe('6');
  });

  it('falls back to feDropShadow when spread is 0', () => {
    const svg = makeSvg();
    applyEffects(makeEl(), { shadows: [{ x: 1, y: 1, blur: 4, color: '#000', spread: 0 }] }, svg);
    expect(svg.querySelector('feDropShadow')).not.toBeNull();
    expect(svg.querySelector('feMorphology')).toBeNull();
  });
});

describe('applyEffects — duotone', () => {
  it('maps luminance to a two-color ramp (feColorMatrix + feComponentTransfer)', () => {
    const svg = makeSvg();
    const el = makeEl();
    applyEffects(el, { duotone: { shadow: '#1B1B3A', highlight: '#F5C518' } }, svg);
    expect(el.getAttribute('filter')).toMatch(/^url\(#fx-/);
    const lum = svg.querySelector('feColorMatrix[type="matrix"]');
    expect(lum).not.toBeNull();
    const ct = svg.querySelector('feComponentTransfer')!;
    expect(ct).not.toBeNull();
    const r = ct.querySelector('feFuncR')!;
    expect(r.getAttribute('type')).toBe('table');
    // shadow #1B → 0.106, highlight #F5 → 0.961
    expect(r.getAttribute('tableValues')).toMatch(/^0\.1\d+ 0\.9\d+$/);
  });
});

describe('applyEffects — posterize / saturate', () => {
  it('posterize emits discrete feComponentTransfer with N levels', () => {
    const svg = makeSvg();
    applyEffects(makeEl(), { posterize: 4 }, svg);
    const fn = svg.querySelector('feComponentTransfer feFuncR')!;
    expect(fn.getAttribute('type')).toBe('discrete');
    expect(fn.getAttribute('tableValues')!.split(' ')).toHaveLength(4);
  });

  it('saturate emits a saturate feColorMatrix', () => {
    const svg = makeSvg();
    applyEffects(makeEl(), { saturate: 0 }, svg);
    const cm = svg.querySelector('feColorMatrix[type="saturate"]')!;
    expect(cm.getAttribute('values')).toBe('0');
  });
});

describe('applyEffects — grain', () => {
  it('overlays clipped turbulence noise', () => {
    const svg = makeSvg();
    applyEffects(makeEl(), { grain: 0.5 }, svg);
    expect(svg.querySelector('feTurbulence')).not.toBeNull();
    expect(svg.querySelector('feBlend')).not.toBeNull();
  });

  it('speckles paper without greying it: the tone holds, the spread grows with k', () => {
    const stats = (k: number): { mean: number; std: number } => {
      const svg = makeSvg();
      svg.setAttribute('xmlns', SVG_NS);
      svg.setAttribute('width', '200'); svg.setAttribute('height', '200');
      const el = makeEl();
      for (const [a, v] of [['width', '200'], ['height', '200'], ['fill', '#EEE9DF']]) el.setAttribute(a ?? '', v ?? '');
      svg.appendChild(el);
      applyEffects(el, { grain: k }, svg);
      const px = new Resvg(new XMLSerializer().serializeToString(svg)).render().pixels;
      let s = 0, s2 = 0, n = 0;
      for (let y = 30; y < 170; y++) for (let x = 30; x < 170; x++) { const r = px[(y * 200 + x) * 4] ?? 0; s += r; s2 += r * r; n++; }
      const mean = s / n;
      return { mean, std: Math.sqrt(s2 / n - mean * mean) };
    };
    const soft = stats(0.3), full = stats(1);
    expect(238 - stats(0.6).mean).toBeLessThan(10); // was ~100 levels darker
    expect(soft.std).toBeGreaterThan(2);
    expect(full.std).toBeGreaterThan(soft.std * 2);
  });
});

describe('applyEffects — backdrop_blur', () => {
  it('sets backdropFilter style (glassmorphism, HTML contexts)', () => {
    const svg = makeSvg();
    const el = makeEl();
    applyEffects(el, { backdrop_blur: 12 }, svg);
    expect((el as unknown as HTMLElement).style.backdropFilter).toBe('blur(12px)');
  });
});

describe('applyEffects — no effects', () => {
  it('does not add filter when no shadows or blur', () => {
    const svg = makeSvg();
    const el = makeEl();
    applyEffects(el, { opacity: 1 }, svg);
    expect(el.getAttribute('filter')).toBeNull();
    expect(svg.querySelector('filter')).toBeNull();
  });

  it('does not create defs when not needed', () => {
    const svg = makeSvg();
    const el = makeEl();
    applyEffects(el, {}, svg);
    expect(el.getAttribute('filter')).toBeNull();
  });
});

describe('applyEffects — motion blur', () => {
  const box = { x: 100, y: 20, width: 200, height: 60 };

  it('averages the copies pairwise along the travel, in a region that holds the whole smear', () => {
    const svg = makeSvg();
    applyEffects(makeEl(), { motion_blur: { dx: 6, dy: 0, samples: 4, box } }, svg);
    const offsets = [...svg.querySelectorAll('feOffset')].map(o => Number(o.getAttribute('dx')));
    expect(offsets).toEqual([-3, -1, 1, 3]);
    const sums = [...svg.querySelectorAll('feComposite')];
    expect(sums).toHaveLength(3);
    expect(sums.every(c => c.getAttribute('operator') === 'arithmetic' && c.getAttribute('k2') === '0.5' && c.getAttribute('k3') === '0.5')).toBe(true);
    const f = svg.querySelector('filter');
    // Half the travel each way plus the usual 40%: 100 − 3 − 80 = 17, 200 + 6 + 160 = 366.
    expect([f?.getAttribute('filterUnits'), f?.getAttribute('x'), f?.getAttribute('width')]).toEqual(['userSpaceOnUse', '17', '366']);
    expect(svg.querySelector('feGaussianBlur')).toBeNull();
  });

  it('closes the gaps with a blur along the travel once the copies stand apart', () => {
    const svg = makeSvg();
    applyEffects(makeEl(), { motion_blur: { dx: 0, dy: 310, samples: 32, box } }, svg);
    expect(svg.querySelector('feGaussianBlur')?.getAttribute('stdDeviation')).toBe('0 5');
  });
});
