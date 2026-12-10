import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import * as yaml from 'js-yaml';
import { duplicatePage, setMaster } from './page-ops';
import { appendPage } from '../engine-layer-tools';
import { measureText } from './text-measure-op';
import type { DesignSpec, Layer } from '../../schema/types';

let tmp: string;
beforeEach(() => { tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'folio-pages-')); });
afterEach(() => { fs.rmSync(tmp, { recursive: true, force: true }); });

const text = (id: string, value: string, extra: Record<string, unknown> = {}): Layer =>
  ({ id, type: 'text', z: 2, x: 80, y: 100, width: 900, height: 60, content: { type: 'plain', value }, style: { font_size: 40, font_family: 'Inter' }, ...extra }) as unknown as Layer;
const SPEC = {
  _protocol: 'design/v1',
  meta: { id: 'c', name: 'Deck', type: 'carousel', created: '', modified: '' },
  document: { width: 1080, height: 1350 },
  pages: [
    { id: 'p1', label: 'Cover', layers: [text('p1_title', 'Cover')] },
    { id: 'p2', label: 'Two', layers: [text('p2_title', 'Two'), text('p2_note', 'note')] },
  ],
};
const write = (): string => { const p = path.join(tmp, 'c.design.yaml'); fs.writeFileSync(p, yaml.dump(SPEC)); return p; };
const read = (p: string): DesignSpec => yaml.load(fs.readFileSync(p, 'utf-8')) as DesignSpec;
const kids = (l: Layer | undefined): Layer[] => ((l as { layers?: Layer[] } | undefined)?.layers ?? []);
const value = (l: Layer | undefined): string => (l as { content?: { value?: string } } | undefined)?.content?.value ?? '';

describe('manage_design op:duplicate_page', () => {
  it('copies a page right after itself, ids rewritten by prefix', () => {
    const p = write();
    const r = duplicatePage({ design_path: p, page_id: 'p2', new_page_id: 'p3', rename_ids: { from: 'p2_', to: 'p3_' } });
    expect(r.success).toBe(true);
    const pages = read(p).pages ?? [];
    expect(pages.map(x => x.id)).toEqual(['p1', 'p2', 'p3']);
    expect(pages[2]?.layers?.map(l => l.id)).toEqual(['p3_title', 'p3_note']);
    expect(pages[1]?.layers?.map(l => l.id)).toEqual(['p2_title', 'p2_note']);
  });

  it('never collides a page id, and names a missing page', () => {
    const p = write();
    duplicatePage({ design_path: p, page_id: 'p1' });
    duplicatePage({ design_path: p, page_id: 'p1' });
    expect(read(p).pages?.map(x => x.id)).toEqual(['p1', 'p1-copy-2', 'p1-copy', 'p2']);
    const bad = duplicatePage({ design_path: p, page_id: 'nope' });
    expect(bad.success).toBe(false);
    expect(String(bad.hint)).toContain('p1');
  });
});

describe('manage_design op:master', () => {
  const below = [{ id: 'paper', type: 'rect', pos: [0, 0, 1080, 1350], fill: '#F4EFE6' }];
  const above = [{ id: 'folio', type: 'text', pos: [900, 1280, 120, 30], text: '{page} / {pages}', size: 20 }];

  it('stamps locked groups under and over every page, page numbers filled in', () => {
    const p = write();
    const r = setMaster({ design_path: p, below, above, skip: { p1: ['folio'] } });
    expect(r.success).toBe(true);
    const pages = read(p).pages ?? [];
    for (const pg of pages) {
      expect(pg.layers?.[0]?.id).toBe('master_below');
      expect(pg.layers?.[0]?.locked).toBe(true);
      expect(pg.layers?.[pg.layers.length - 1]?.id).toBe('master_above');
    }
    expect(kids(pages[0]?.layers?.at(-1))).toHaveLength(0);           // skipped on the cover
    expect(value(kids(pages[1]?.layers?.at(-1))[0])).toBe('2 / 2');
  });

  it('restamps on a second call and on append_page, never doubling', () => {
    const p = write();
    setMaster({ design_path: p, below, above });
    setMaster({ design_path: p, above });                               // below kept, above restamped
    appendPage({ design_path: p, page_id: 'p3', layers: [text('p3_title', 'Three')] });
    const pages = read(p).pages ?? [];
    expect(pages).toHaveLength(3);
    for (const pg of pages) expect(pg.layers?.filter(l => l.id.startsWith('master_'))).toHaveLength(2);
    expect(value(kids(pages[0]?.layers?.at(-1))[0])).toBe('1 / 3');   // {pages} moved with the new page
    expect(value(kids(pages[2]?.layers?.at(-1))[0])).toBe('3 / 3');
  });

  it('[] clears a side', () => {
    const p = write();
    setMaster({ design_path: p, below, above });
    setMaster({ design_path: p, below: [] });
    const pg = read(p).pages?.[1];
    expect(pg?.layers?.some(l => l.id === 'master_below')).toBe(false);
    expect(pg?.layers?.some(l => l.id === 'master_above')).toBe(true);
  });
});

describe('manage_design op:measure', () => {
  it('free text: lines, exact widths from the font files, height, fits', () => {
    const r = measureText({ text: 'The quick brown fox jumps over the lazy dog again and again', font: 'Inter', size: 40, width: 500, line_height: 1.5 }) as unknown as
      { success: boolean; lines: { width: number }[]; line_count: number; height: number; fits: boolean; exact: boolean };
    expect(r.success).toBe(true);
    expect(r.line_count).toBeGreaterThan(1);
    expect(r.height).toBeCloseTo(r.line_count * 60, 0);
    for (const l of r.lines) expect(l.width).toBeLessThanOrEqual(500);
    expect(r.fits).toBe(true);
  });

  it('a placed layer in a rotated group: drawn boxes on the canvas, and find', () => {
    const p = path.join(tmp, 'r.design.yaml');
    fs.writeFileSync(p, yaml.dump({ ...SPEC, pages: [{ id: 'p1', layers: [
      { id: 'g', type: 'group', z: 1, x: 0, y: 0, width: 1080, height: 1350, rotation: 90, layers: [text('t', 'find the word here')] },
    ] }] }));
    const r = measureText({ design_path: p, layer_id: 't', find: 'word' }) as unknown as
      { success: boolean; rotation: number; matches: { box: { w: number; h: number } }[] };
    expect(r.success).toBe(true);
    expect(r.rotation).toBe(90);
    expect(r.matches).toHaveLength(1);
    const b = r.matches[0]?.box;
    expect(b?.h).toBeGreaterThan(b?.w ?? 0);                            // a word turned on its side
  });
});
