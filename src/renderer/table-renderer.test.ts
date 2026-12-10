import { describe, it, expect } from 'vitest';
import { renderTable, tableGeometry, columnLetter, parseA1, fitCell } from './table-renderer';
import { expandShorthandLayers } from '../mcp/shorthand-parser';
import type { TableLayer } from '../schema/types';

const T: TableLayer = {
  id: 't', type: 'table', z: 1, x: 100, y: 200, width: 800, height: 400,
  rows: [['Field', 'Data', 'Tokens'], ['Law', 'Public', 12000], ['Medicine', 'Private', 900]],
  columns: [2, 1, 1], style: { font_family: 'Inter', font_size: 20 },
};

describe('table layer', () => {
  it('splits the box: relative columns, even rows, spreadsheet chrome', () => {
    const g = tableGeometry(T);
    expect(g.colW.map(Math.round)).toEqual([400, 200, 200]);
    expect(g.colX[0]).toBe(100);
    expect(g.rowH).toBeCloseTo(400 / 3, 6);
    const s = tableGeometry({ ...T, sheet: true });
    expect(s.gutter).toBeGreaterThan(0);
    expect(s.rowY[0]).toBeCloseTo(200 + 100, 6);           // under the letter strip (4 rows → 100 each)
    expect((s.colX[0] ?? 0)).toBeCloseTo(100 + s.gutter, 6);
  });

  it('A1 addressing both ways', () => {
    expect([0, 1, 25, 26, 27].map(columnLetter)).toEqual(['A', 'B', 'Z', 'AA', 'AB']);
    expect(parseA1('B3')).toEqual({ col: 1, row: 2 });
    expect(parseA1('aa1')).toEqual({ col: 26, row: 0 });
    expect(parseA1('3B')).toBeNull();
  });

  it('cuts a value too wide for its cell, with an ellipsis', () => {
    const style = { font_family: 'Inter', font_size: 20 };
    expect(fitCell('short', 300, style)).toBe('short');
    const cut = fitCell('a very long value that cannot possibly fit here', 120, style);
    expect(cut.endsWith('…')).toBe(true);
    expect(cut.length).toBeLessThan(20);
  });

  it('draws header bold, numbers right, cell styles by address, sheet letters', () => {
    const g = renderTable({ ...T, sheet: true, cells: { A3: { strike: true, fill: '#F7D94C' } } });
    const texts = Array.from(g.querySelectorAll('text'));
    const by = (s: string): Element | undefined => texts.find(t => t.textContent === s);
    expect(by('Field')?.getAttribute('font-weight')).toBe('600');
    expect(by('12000')?.getAttribute('text-anchor')).toBe('end');
    expect(by('Medicine')?.getAttribute('text-decoration')).toBe('line-through');
    expect(Array.from(g.querySelectorAll('rect')).some(r => r.getAttribute('fill') === '#F7D94C')).toBe(true);
    for (const s of ['A', 'B', 'C', '1', '2', '3']) expect(by(s)).toBeDefined();
    expect(g.getAttribute('data-layer-id')).toBe('t');
  });

  it('shorthand: size is the font size, pos is the box, the rest carries through', () => {
    const [l] = expandShorthandLayers([{ id: 't', type: 'table', pos: [80, 200, 900, 400], size: 22, font: 'Inter', color: '#111', rows: [['a', 'b']], sheet: true, cells: { A1: { bold: true } } } as never]);
    const t = l as TableLayer;
    expect([t.x, t.y, t.width, t.height]).toEqual([80, 200, 900, 400]);
    expect(t.style).toEqual({ font_size: 22, font_family: 'Inter', color: '#111' });
    expect(t.sheet).toBe(true);
    expect(t.cells?.['A1']?.bold).toBe(true);
  });
});

describe('table shorthand door', () => {
  it('the key linter knows every table field (none reported as ignored)', async () => {
    const { diagnoseShorthandKeys } = await import('../mcp/shorthand-parser');
    const notes = diagnoseShorthandKeys([{ id: 't', type: 'table', pos: [0, 0, 100, 100], rows: [['a']], columns: [1], sheet: true, header: true, header_fill: '#eee', header_color: '#111', grid: '#ccc', zebra: '#fafafa', pad: 8, cells: { A1: { bold: true } } } as never]);
    expect(notes.join(' ')).not.toContain('unrecognized');
  });
});
