import { describe, it, expect } from 'vitest';
import { boundsOf, canvasCorners, findWithAncestors, storedBox, toCanvas, totalRotation } from './world-geometry';
import { inspectLayer } from '../mcp/engine/inspect-detail';
import type { DesignSpec } from '../schema/types';

const page = { id: 'pg', type: 'group', x: 0, y: 0, width: 400, height: 400, rotation: 90, layers: [
  { id: 'word', type: 'text', x: 200, y: 200, width: 200, height: 20 },
  { id: 'flat', type: 'group', x: 0, y: 0, width: 400, height: 400, layers: [{ id: 'deep', type: 'rect', x: 300, y: 100, width: 10, height: 10 }] },
] };

describe('world geometry', () => {
  it('a point inside a rotated group lands where the group turns it', () => {
    const p = toCanvas({ x: 300, y: 210 }, null, [page]);
    expect(p.x).toBeCloseTo(190, 9);
    expect(p.y).toBeCloseTo(300, 9);
  });

  it('finds a nested layer with its ancestors, outermost first', () => {
    const hit = findWithAncestors([page], 'deep');
    expect(hit?.ancestors.map(a => a.id)).toEqual(['pg', 'flat']);
    expect(totalRotation(hit?.layer ?? {}, hit?.ancestors ?? [])).toBe(90);
  });

  it('a layer turns about its own centre before its group turns it', () => {
    const l = { x: 0, y: 0, width: 100, height: 20, rotation: 90 };
    const b = boundsOf(canvasCorners(storedBox(l), l, []));
    expect(b.x).toBeCloseTo(40, 9);
    expect(b.w).toBeCloseTo(20, 9);
    expect(b.h).toBeCloseTo(100, 9);
  });
});

describe('inspect {layer_id} — where it is drawn', () => {
  const spec = { version: '1', meta: { name: 't', type: 'poster' }, document: { width: 400, height: 400 }, layers: [page] } as unknown as DesignSpec;

  it('reports the drawn box of a layer on a rotated page', () => {
    const r = inspectLayer(spec, 'x.design.yaml', 'word') as unknown as { drawn?: { rotation: number; box: { x: number; y: number; w: number; h: number } } };
    expect(r.drawn?.rotation).toBe(90);
    expect(r.drawn?.box).toEqual({ x: 180, y: 200, w: 20, h: 200 });
  });

  it('says nothing extra when nothing turns the layer', () => {
    const flat = { ...spec, layers: [{ id: 'a', type: 'rect', x: 1, y: 2, width: 3, height: 4 }] } as unknown as DesignSpec;
    expect((inspectLayer(flat, 'x.design.yaml', 'a') as unknown as { drawn?: unknown }).drawn).toBeUndefined();
  });
});
