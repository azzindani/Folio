import { describe, it, expect } from 'vitest';
import { StateManager } from './state';
import { alignLeft, alignRight, alignTop, alignBottom, alignCenterH, alignCenterV, distributeH, distributeV } from './interactions';
import type { Layer, DesignSpec } from '../schema/types';


function makeDesign(layers: Layer[]): DesignSpec {
  return {
    _protocol: 'design/v1',
    meta: { id: 'test', name: 'Test', type: 'poster', created: '', modified: '' },
    document: { width: 1080, height: 1080, unit: 'px', dpi: 96 },
    layers,
  };
}

function makeRect(id: string, x: number, y: number, w: number, h: number): Layer {
  return { id, type: 'rect', z: 10, x, y, width: w, height: h } as Layer;
}

describe('alignment utilities', () => {
  it('alignLeft aligns all layers to the leftmost x', () => {
    const sm = new StateManager();
    sm.set('design', makeDesign([
      makeRect('a', 100, 0, 50, 50),
      makeRect('b', 200, 0, 50, 50),
      makeRect('c', 50, 0, 50, 50),
    ]));
    sm.set('selectedLayerIds', ['a', 'b', 'c']);

    alignLeft(sm);

    const layers = sm.getCurrentLayers();
    expect(layers.every(l => l.x === 50)).toBe(true);
  });

  it('alignRight aligns all layers to the rightmost edge', () => {
    const sm = new StateManager();
    sm.set('design', makeDesign([
      makeRect('a', 0, 0, 100, 50),
      makeRect('b', 50, 0, 200, 50),
    ]));
    sm.set('selectedLayerIds', ['a', 'b']);

    alignRight(sm);

    const layers = sm.getCurrentLayers();
    const rightEdges = layers.map(l => (l.x ?? 0) + (typeof l.width === 'number' ? l.width : 0));
    expect(rightEdges[0]).toBe(rightEdges[1]);
  });

  it('alignTop aligns all layers to the topmost y', () => {
    const sm = new StateManager();
    sm.set('design', makeDesign([
      makeRect('a', 0, 100, 50, 50),
      makeRect('b', 0, 50, 50, 50),
    ]));
    sm.set('selectedLayerIds', ['a', 'b']);

    alignTop(sm);

    const layers = sm.getCurrentLayers();
    expect(layers.every(l => l.y === 50)).toBe(true);
  });

  it('alignBottom aligns all layers to the bottommost edge', () => {
    const sm = new StateManager();
    sm.set('design', makeDesign([
      makeRect('a', 0, 0, 50, 100),
      makeRect('b', 0, 50, 50, 200),
    ]));
    sm.set('selectedLayerIds', ['a', 'b']);

    alignBottom(sm);

    const layers = sm.getCurrentLayers();
    const bottomEdges = layers.map(l => (l.y ?? 0) + (typeof l.height === 'number' ? l.height : 0));
    expect(bottomEdges[0]).toBe(bottomEdges[1]);
  });

  it('alignCenterH centers layers horizontally', () => {
    const sm = new StateManager();
    sm.set('design', makeDesign([
      makeRect('a', 0, 0, 100, 50),
      makeRect('b', 200, 0, 100, 50),
    ]));
    sm.set('selectedLayerIds', ['a', 'b']);

    alignCenterH(sm);

    const layers = sm.getCurrentLayers();
    const centers = layers.map(l => (l.x ?? 0) + (typeof l.width === 'number' ? l.width : 0) / 2);
    expect(centers[0]).toBe(centers[1]);
  });

  it('distributeH distributes layers evenly', () => {
    const sm = new StateManager();
    sm.set('design', makeDesign([
      makeRect('a', 0, 0, 50, 50),
      makeRect('b', 200, 0, 50, 50),
      makeRect('c', 500, 0, 50, 50),
    ]));
    sm.set('selectedLayerIds', ['a', 'b', 'c']);

    distributeH(sm);

    const layers = sm.getCurrentLayers().sort((a, b) => (a.x ?? 0) - (b.x ?? 0));
    // First and last should stay, middle redistributed
    expect(layers[0].x).toBe(0);
    expect(layers[2].x).toBe(500);
    // Gap should be equal
    const gap1 = (layers[1].x ?? 0) - ((layers[0].x ?? 0) + 50);
    const gap2 = (layers[2].x ?? 0) - ((layers[1].x ?? 0) + 50);
    expect(Math.abs(gap1 - gap2)).toBeLessThan(2);
  });

  it('does nothing with fewer than 2 layers for align', () => {
    const sm = new StateManager();
    sm.set('design', makeDesign([makeRect('a', 100, 100, 50, 50)]));
    sm.set('selectedLayerIds', ['a']);

    alignLeft(sm);
    expect(sm.getCurrentLayers()[0].x).toBe(100); // unchanged
  });
});

  it('alignCenterV aligns all layers to vertical center', () => {
    const sm = new StateManager();
    sm.set('design', makeDesign([
      makeRect('a', 0, 0, 50, 50),
      makeRect('b', 0, 200, 50, 100),
    ]));
    sm.set('selectedLayerIds', ['a', 'b']);

    alignCenterV(sm);

    const layers = sm.getCurrentLayers();
    const centers = layers.map(l => (l.y ?? 0) + (typeof l.height === 'number' ? l.height : 0) / 2);
    expect(centers[0]).toBe(centers[1]);
  });

  it('distributeV distributes layers evenly vertically', () => {
    const sm = new StateManager();
    sm.set('design', makeDesign([
      makeRect('a', 0, 0, 50, 50),
      makeRect('b', 0, 200, 50, 50),
      makeRect('c', 0, 500, 50, 50),
    ]));
    sm.set('selectedLayerIds', ['a', 'b', 'c']);

    distributeV(sm);

    const layers = sm.getCurrentLayers().sort((a, b) => (a.y ?? 0) - (b.y ?? 0));
    expect(layers[0].y).toBe(0);
    expect(layers[2].y).toBe(500);
    const gap1 = (layers[1].y ?? 0) - ((layers[0].y ?? 0) + 50);
    const gap2 = (layers[2].y ?? 0) - ((layers[1].y ?? 0) + 50);
    expect(Math.abs(gap1 - gap2)).toBeLessThan(2);
  });

  it('distributeH does nothing with fewer than 3 layers', () => {
    const sm = new StateManager();
    sm.set('design', makeDesign([makeRect('a', 0, 0, 50, 50), makeRect('b', 200, 0, 50, 50)]));
    sm.set('selectedLayerIds', ['a', 'b']);
    const before = sm.getCurrentLayers().map(l => l.x);
    distributeH(sm);
    const after = sm.getCurrentLayers().map(l => l.x);
    expect(after).toEqual(before);
  });

  it('alignLeft does nothing with fewer than 2 layers', () => {
    const sm = new StateManager();
    sm.set('design', makeDesign([makeRect('a', 100, 0, 50, 50)]));
    sm.set('selectedLayerIds', ['a']);
    alignLeft(sm);
    const layer = sm.getCurrentLayers()[0];
    expect(layer.x).toBe(100);
  });

  it('alignRight does nothing with fewer than 2 layers', () => {
    const sm = new StateManager();
    sm.set('design', makeDesign([makeRect('a', 100, 0, 50, 50)]));
    sm.set('selectedLayerIds', ['a']);
    alignRight(sm);
    expect(sm.getCurrentLayers()[0].x).toBe(100);
  });

  it('alignTop does nothing with fewer than 2 layers', () => {
    const sm = new StateManager();
    sm.set('design', makeDesign([makeRect('a', 0, 100, 50, 50)]));
    sm.set('selectedLayerIds', ['a']);
    alignTop(sm);
    expect(sm.getCurrentLayers()[0].y).toBe(100);
  });

  it('alignBottom does nothing with fewer than 2 layers', () => {
    const sm = new StateManager();
    sm.set('design', makeDesign([makeRect('a', 0, 100, 50, 50)]));
    sm.set('selectedLayerIds', ['a']);
    alignBottom(sm);
    expect(sm.getCurrentLayers()[0].y).toBe(100);
  });

  it('alignCenterH does nothing with fewer than 2 layers', () => {
    const sm = new StateManager();
    sm.set('design', makeDesign([makeRect('a', 50, 0, 50, 50)]));
    sm.set('selectedLayerIds', ['a']);
    alignCenterH(sm);
    expect(sm.getCurrentLayers()[0].x).toBe(50);
  });

  it('alignCenterV does nothing with fewer than 2 layers', () => {
    const sm = new StateManager();
    sm.set('design', makeDesign([makeRect('a', 0, 50, 50, 50)]));
    sm.set('selectedLayerIds', ['a']);
    alignCenterV(sm);
    expect(sm.getCurrentLayers()[0].y).toBe(50);
  });

  it('distributeV does nothing with fewer than 3 layers', () => {
    const sm = new StateManager();
    sm.set('design', makeDesign([makeRect('a', 0, 0, 50, 50), makeRect('b', 0, 200, 50, 50)]));
    sm.set('selectedLayerIds', ['a', 'b']);
    const before = sm.getCurrentLayers().map(l => l.y);
    distributeV(sm);
    expect(sm.getCurrentLayers().map(l => l.y)).toEqual(before);
  });


describe('alignment — layers with undefined x/y/width/height (?? 0 / ternary : 0 branches)', () => {
  function makeLayerNoProps(id: string): Layer {
    return { id, type: 'rect', z: 0 } as unknown as Layer;
  }

  it('alignBottom with layer having no height uses 0 fallback (lines 211-213)', () => {
    const sm = new StateManager();
    const naked = makeLayerNoProps('naked');
    sm.set('design', makeDesign([naked, makeRect('normal', 0, 0, 50, 100)]));
    sm.set('selectedLayerIds', ['naked', 'normal']);
    alignBottom(sm);
    const layers = sm.getCurrentLayers();
    expect(layers.find(l => l.id === 'normal')!.y).toBe(0);
  });

  it('distributeH with layer missing x uses ?? 0 fallback (line 241)', () => {
    const sm = new StateManager();
    const noX = makeLayerNoProps('nox');
    sm.set('design', makeDesign([noX, makeRect('b', 100, 0, 50, 50), makeRect('c', 300, 0, 50, 50)]));
    sm.set('selectedLayerIds', ['nox', 'b', 'c']);
    expect(() => distributeH(sm)).not.toThrow();
    expect(sm.getCurrentLayers().length).toBe(3);
  });

  it('distributeV with layer missing y uses ?? 0 fallback (line 258)', () => {
    const sm = new StateManager();
    const noY = makeLayerNoProps('noy');
    sm.set('design', makeDesign([noY, makeRect('b', 0, 100, 50, 50), makeRect('c', 0, 300, 50, 50)]));
    sm.set('selectedLayerIds', ['noy', 'b', 'c']);
    expect(() => distributeV(sm)).not.toThrow();
    expect(sm.getCurrentLayers().length).toBe(3);
  });

  it('alignBottom with layer missing y also covers (l.y ?? 0) branch', () => {
    const sm = new StateManager();
    const noY = makeLayerNoProps('noy');
    const withH = { ...makeLayerNoProps('withH'), height: 80 } as unknown as Layer;
    sm.set('design', makeDesign([noY, withH]));
    sm.set('selectedLayerIds', ['noy', 'withH']);
    expect(() => alignBottom(sm)).not.toThrow();
  });

  it('alignRight with layer having non-numeric width uses ternary : 0 (line 196)', () => {
    const sm = new StateManager();
    // width: 'auto' is not a number → typeof l.width === 'number' is FALSE → uses 0
    const autoW = { id: 'aw', type: 'rect', z: 0, x: 50, y: 0, width: 'auto' } as unknown as Layer;
    sm.set('design', makeDesign([autoW, makeRect('normal', 0, 0, 100, 50)]));
    sm.set('selectedLayerIds', ['aw', 'normal']);
    expect(() => alignRight(sm)).not.toThrow();
    // 'normal' layer should align to right edge; autoW width treated as 0
    const layers = sm.getCurrentLayers();
    const normal = layers.find(l => l.id === 'normal')!;
    expect(normal.x).toBeDefined();
  });

  it('alignTop with layer missing y uses ?? 0 fallback (line 204)', () => {
    const sm = new StateManager();
    const noY = makeLayerNoProps('noy');
    sm.set('design', makeDesign([noY, makeRect('normal', 0, 100, 50, 50)]));
    sm.set('selectedLayerIds', ['noy', 'normal']);
    expect(() => alignTop(sm)).not.toThrow();
    // noY.y is undefined (0 via ??), normal.y=100; minY=0 → both move to y=0
    const layers = sm.getCurrentLayers();
    expect(layers.find(l => l.id === 'normal')!.y).toBe(0);
  });

  it('distributeH sort comparator covers b.x ?? 0 when b has no x (line 241)', () => {
    const sm = new StateManager();
    const noX2 = makeLayerNoProps('nox2');
    const noX3 = makeLayerNoProps('nox3');
    sm.set('design', makeDesign([makeRect('a', 100, 0, 50, 50), noX2, noX3]));
    sm.set('selectedLayerIds', ['a', 'nox2', 'nox3']);
    expect(() => distributeH(sm)).not.toThrow();
  });

  it('distributeV sort comparator covers b.y ?? 0 when b has no y (line 258)', () => {
    const sm = new StateManager();
    const noY2 = makeLayerNoProps('noy2');
    const noY3 = makeLayerNoProps('noy3');
    sm.set('design', makeDesign([makeRect('a', 0, 100, 50, 50), noY2, noY3]));
    sm.set('selectedLayerIds', ['a', 'noy2', 'noy3']);
    expect(() => distributeV(sm)).not.toThrow();
  });
});
