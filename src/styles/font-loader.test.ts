// @vitest-environment jsdom
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { ensureDesignFonts, designFontFamilies, _resetFontLoader } from './font-loader';

// The bundle the export draws with: Source Serif 4 (upright + italic) and Inter.
const INDEX = [
  { family: 'Source Serif 4', weight: 400, style: 'normal', file: 'SourceSerif4-Regular.ttf' },
  { family: 'Source Serif 4', weight: 400, style: 'italic', file: 'SourceSerif4-Italic.ttf' },
  { family: 'Inter', weight: 700, style: 'normal', file: 'Inter-Bold.ttf' },
];

const made: { family: string; src: string; desc: FontFaceDescriptors }[] = [];
class FakeFace {
  constructor(public family: string, src: string, desc: FontFaceDescriptors) { made.push({ family, src, desc }); }
  load(): Promise<this> { return Promise.resolve(this); }
}

describe('ensureDesignFonts', () => {
  beforeEach(() => {
    _resetFontLoader();
    made.length = 0;
    vi.stubGlobal('fetch', vi.fn(() => Promise.resolve(new Response(JSON.stringify(INDEX)))));
    vi.stubGlobal('FontFace', FakeFace);
    Object.defineProperty(document, 'fonts', { value: { add: vi.fn() }, configurable: true });
  });
  afterEach(() => vi.unstubAllGlobals());

  const links = (): HTMLLinkElement[] =>
    [...document.head.querySelectorAll('link[data-folio-fonts="design"]')] as HTMLLinkElement[];
  const settle = (): Promise<void> => new Promise(r => setTimeout(r, 200));

  it('a bundled family registers the export\'s own files, every face, under the authored name', async () => {
    ensureDesignFonts(['"Source Serif 4", serif']);
    await vi.waitFor(() => expect(made).toHaveLength(2), { timeout: 3000 });
    expect(made.map(m => m.src)).toEqual(['url("/__fonts/SourceSerif4-Regular.ttf")', 'url("/__fonts/SourceSerif4-Italic.ttf")']);
    expect(made.every(m => m.family === 'Source Serif 4')).toBe(true);
    expect(made[1]?.desc.style).toBe('italic');
    expect(links()).toHaveLength(0);
  });

  it('a family the bundle lacks falls back to one Google link each', async () => {
    ensureDesignFonts(['Orbitron', 'Bricolage Grotesque']);
    await settle();
    expect(links()).toHaveLength(2);
    expect(links()[0]?.href).toContain('family=Orbitron');
  });

  it('skips theme tokens, generics and blanks, and loads each family once', async () => {
    ensureDesignFonts(['$heading', 'sans-serif', '', 'Orbitron']);
    ensureDesignFonts(['orbitron', 'Inter']);
    await settle();
    expect(links()).toHaveLength(1);
    expect(made.map(m => m.family)).toEqual(['Inter']);
  });

  it('collects every family a design names: styles, rich runs, groups, pages', () => {
    const fams = designFontFamilies({ pages: [{ layers: [
      { style: { font_family: 'Inter' } },
      { content: { spans: [{ text: 'a', font_family: 'Caveat' }] } },
      { layers: [{ style: { font_family: 'Source Serif 4' } }] },
    ] }] });
    expect(fams.sort()).toEqual(['Caveat', 'Inter', 'Source Serif 4']);
  });
});
