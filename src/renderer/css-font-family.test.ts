import { describe, it, expect } from 'vitest';
import { Resvg } from '@resvg/resvg-js';
import { cssFontFamily } from './css-font-family';

describe('cssFontFamily — a family name the browser accepts', () => {
  it('quotes a name with a token that starts with a digit', () => {
    expect(cssFontFamily('Source Serif 4')).toBe("'Source Serif 4'");
    expect(cssFontFamily('Source Serif 4, serif')).toBe("'Source Serif 4', serif");
  });

  it('leaves valid, generic and quoted stacks exactly as written', () => {
    for (const s of ['Inter, sans-serif', 'Instrument Serif', 'IBM Plex Mono', "'Space Mono',monospace", 'Inter,sans-serif']) {
      expect(cssFontFamily(s)).toBe(s);
    }
  });

  it('resvg still finds the face when the name is quoted', () => {
    const svg = (fam: string): string => `<svg xmlns="http://www.w3.org/2000/svg" width="400" height="80"><text x="0" y="60" font-family="${fam}" font-size="48">Personal</text></svg>`;
    const font = { fontFiles: ['src/mcp/fonts/SourceSerif4-Regular.ttf'], loadSystemFonts: false, defaultFontFamily: 'IBM Plex Mono' };
    const w = (fam: string): number => new Resvg(svg(fam), { font }).getBBox()?.width ?? 0;
    expect(w(cssFontFamily('Source Serif 4'))).toBeCloseTo(w('Source Serif 4'), 3);
  });
});
