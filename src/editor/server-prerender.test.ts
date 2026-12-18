import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { prerenderBlock, prefixIds, fitWidthCss, renderFirstPage } from './server-prerender';
import { svgFamilies, usedFaces, matchFace } from './server-prerender-fonts';
import { rasterizedByResvg, resolveAssetUrl } from '../renderer/render-context';

let root = '';
const DESIGN = `document:
  width: 1080
  height: 1350
pages:
  - id: p1
    layers:
      - id: bg
        type: rect
        x: 0
        y: 0
        width: 1080
        height: 1350
        fill: '#ffeedd'
      - id: pic
        type: image
        src: assets/images/a.png
        x: 10
        y: 10
        width: 100
        height: 100
      - id: t
        type: text
        x: 80
        y: 120
        width: 900
        content: Hello page one
        style:
          font_family: Instrument Serif
          font_size: 76
  - id: p2
    layers:
      - id: t2
        type: text
        x: 80
        y: 120
        width: 900
        content: Page two text
`;

const write = (rel: string, body: string): string => {
  const abs = path.join(root, rel);
  fs.mkdirSync(path.dirname(abs), { recursive: true });
  fs.writeFileSync(abs, body, 'utf8');
  return abs;
};

beforeEach(() => { root = fs.mkdtempSync(path.join(os.tmpdir(), 'folio-prerender-')); });
afterEach(() => { fs.rmSync(root, { recursive: true, force: true }); });

describe('prerenderBlock', () => {
  it('draws page one into the instant block, ids prefixed, sized by the canvas fit', () => {
    write('proj/designs/a.design.yaml', DESIGN);
    const { block } = prerenderBlock(root, 'proj/designs/a.design.yaml');
    expect(block.startsWith('<div id="folio-instant"')).toBe(true);
    expect(block).toContain('Hello page one');
    expect(block).not.toContain('Page two text');
    expect(block).toContain('aspect-ratio:1080/1350');
    expect(block).toContain('/__project_files/proj/assets/images/a.png'); // the app's own asset URL
    expect(block).not.toMatch(/\bid="(?!pv-|folio-instant)/);
  });

  it('serves a cached block until the design changes', () => {
    const abs = write('proj/designs/a.design.yaml', DESIGN);
    const first = prerenderBlock(root, 'proj/designs/a.design.yaml').block;
    fs.writeFileSync(abs, DESIGN.replace('Hello page one', 'Edited'), 'utf8');
    fs.utimesSync(abs, new Date(), new Date(Date.now() + 5000));
    const second = prerenderBlock(root, 'proj/designs/a.design.yaml').block;
    expect(first).toContain('Hello page one');
    expect(second).toContain('Edited');
  });

  it('nothing for a design whose style packs load client-side, a missing file, or a path outside', () => {
    write('proj/designs/p.design.yaml', `palette:\n  ref: warm\n${DESIGN}`);
    expect(prerenderBlock(root, 'proj/designs/p.design.yaml').block).toBe('');
    expect(prerenderBlock(root, 'proj/designs/gone.design.yaml').block).toBe('');
    expect(prerenderBlock(root, '../etc/passwd').block).toBe('');
  });

  it('leaves the render context as it found it', () => {
    const abs = write('proj/designs/a.design.yaml', DESIGN);
    const before = rasterizedByResvg();
    renderFirstPage(abs, 'proj');
    expect(rasterizedByResvg()).toBe(before);
    expect(resolveAssetUrl('assets/images/a.png')).toBe('assets/images/a.png');
  });
});

describe('helpers', () => {
  it('prefixes ids and every reference to them', () => {
    expect(prefixIds('<g id="a"><use href="#a"/><rect fill="url(#g)"/><use xlink:href="#b"/></g>'))
      .toBe('<g id="pv-a"><use href="#pv-a"/><rect fill="url(#pv-g)"/><use xlink:href="#pv-b"/></g>');
  });

  it('fits with the canvas padding rule, never above 100%', () => {
    const css = fitWidthCss(1080, 1350, 40, 193);
    expect(css).toContain('clamp(16px, (100vw - 2px) * 0.06, 80px)');
    expect(css).toContain('(100dvh - 235px)');
    expect(css).toContain('1080px');
  });

  it('reads families from attributes and style, quoted or not', () => {
    const f = svgFamilies('<text font-family="&quot;Instrument Serif&quot;, serif"/><text style="font-family: Caveat; fill:red"/>');
    expect([...f.values()]).toEqual(expect.arrayContaining(['Instrument Serif', 'serif', 'Caveat']));
  });

  it('lists each face text draws, a tspan inheriting its text', () => {
    const u = usedFaces('<text font-family="Caveat" font-weight="600"><tspan>a</tspan><tspan font-style="italic">b</tspan></text><text style="font-family: Inter; font-weight: 700">c</text>');
    expect(u).toEqual([{ key: expect.any(String), weight: 600, style: 'normal' }, { key: expect.any(String), weight: 600, style: 'italic' }, { key: expect.any(String), weight: 700, style: 'normal' }]);
  });

  it('matches weights the way CSS does, the later equal face winning', () => {
    const f = (weight: number, url: string, style = 'normal'): { family: string; url: string; weight: number; style: string } => ({ family: 'x', url, weight, style });
    const faces = [f(400, 'a'), f(700, 'b'), f(700, 'c'), f(300, 'd')];
    expect(matchFace(faces, 700, 'normal')?.url).toBe('c');
    expect(matchFace(faces, 600, 'normal')?.url).toBe('c'); // above 500: heavier first
    expect(matchFace(faces, 450, 'normal')?.url).toBe('a'); // 400–500: up to 500, then lighter
    expect(matchFace(faces, 350, 'normal')?.url).toBe('d'); // below 400: lighter first
    expect(matchFace(faces, 400, 'italic')?.url).toBe('a'); // no italic: the uprights stand in
  });
});
