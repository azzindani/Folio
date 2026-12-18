// Align, distribute and flip — pure edits on the selection, shared by the keyboard,
// align toolbar, command palette, context menu and properties panel.
// (The interact.js InteractionManager that lived here was never instantiated — the
// canvas does its own pointer work in canvas-interactions.ts — yet loading it ran
// interact.js's setup on every editor start: ~110 ms of a phone's open. Removed.)
import type { StateManager } from './state';
import type { Layer } from '../schema/types';


// ── Alignment Utilities ─────────────────────────────────────
export interface Bounds { x: number; y: number; width: number; height: number }

function getLayerBounds(layer: Layer): Bounds {
  return {
    x: layer.x ?? 0,
    y: layer.y ?? 0,
    width: typeof layer.width === 'number' ? layer.width : 0,
    height: typeof layer.height === 'number' ? layer.height : 0,
  };
}

export function alignLeft(state: StateManager): void {
  const layers = state.getSelectedLayers();
  if (layers.length < 2) return;
  const minX = Math.min(...layers.map(l => l.x ?? 0));
  for (const l of layers) state.updateLayer(l.id, { x: minX });
}

export function alignRight(state: StateManager): void {
  const layers = state.getSelectedLayers();
  if (layers.length < 2) return;
  const maxRight = Math.max(...layers.map(l => (l.x ?? 0) + (typeof l.width === 'number' ? l.width : 0)));
  for (const l of layers) {
    const w = typeof l.width === 'number' ? l.width : 0;
    state.updateLayer(l.id, { x: maxRight - w });
  }
}

export function alignTop(state: StateManager): void {
  const layers = state.getSelectedLayers();
  if (layers.length < 2) return;
  const minY = Math.min(...layers.map(l => l.y ?? 0));
  for (const l of layers) state.updateLayer(l.id, { y: minY });
}

export function alignBottom(state: StateManager): void {
  const layers = state.getSelectedLayers();
  if (layers.length < 2) return;
  const maxBottom = Math.max(...layers.map(l => (l.y ?? 0) + (typeof l.height === 'number' ? l.height : 0)));
  for (const l of layers) {
    const h = typeof l.height === 'number' ? l.height : 0;
    state.updateLayer(l.id, { y: maxBottom - h });
  }
}

export function alignCenterH(state: StateManager): void {
  const layers = state.getSelectedLayers();
  if (layers.length < 2) return;
  const bounds = layers.map(getLayerBounds);
  const avgCx = bounds.reduce((s, b) => s + b.x + b.width / 2, 0) / bounds.length;
  for (let i = 0; i < layers.length; i++) {
    state.updateLayer(layers[i].id, { x: Math.round(avgCx - bounds[i].width / 2) });
  }
}

export function alignCenterV(state: StateManager): void {
  const layers = state.getSelectedLayers();
  if (layers.length < 2) return;
  const bounds = layers.map(getLayerBounds);
  const avgCy = bounds.reduce((s, b) => s + b.y + b.height / 2, 0) / bounds.length;
  for (let i = 0; i < layers.length; i++) {
    state.updateLayer(layers[i].id, { y: Math.round(avgCy - bounds[i].height / 2) });
  }
}

export function distributeH(state: StateManager): void {
  const layers = state.getSelectedLayers();
  if (layers.length < 3) return;
  const sorted = [...layers].sort((a, b) => (a.x ?? 0) - (b.x ?? 0));
  const bounds = sorted.map(getLayerBounds);
  const totalWidth = bounds.reduce((s, b) => s + b.width, 0);
  const firstX = bounds[0].x;
  const lastX = bounds[bounds.length - 1].x + bounds[bounds.length - 1].width;
  const gap = (lastX - firstX - totalWidth) / (layers.length - 1);

  let currentX = firstX;
  for (let i = 0; i < sorted.length; i++) {
    state.updateLayer(sorted[i].id, { x: Math.round(currentX) });
    currentX += bounds[i].width + gap;
  }
}

export function distributeV(state: StateManager): void {
  const layers = state.getSelectedLayers();
  if (layers.length < 3) return;
  const sorted = [...layers].sort((a, b) => (a.y ?? 0) - (b.y ?? 0));
  const bounds = sorted.map(getLayerBounds);
  const totalHeight = bounds.reduce((s, b) => s + b.height, 0);
  const firstY = bounds[0].y;
  const lastY = bounds[bounds.length - 1].y + bounds[bounds.length - 1].height;
  const gap = (lastY - firstY - totalHeight) / (layers.length - 1);

  let currentY = firstY;
  for (let i = 0; i < sorted.length; i++) {
    state.updateLayer(sorted[i].id, { y: Math.round(currentY) });
    currentY += bounds[i].height + gap;
  }
}

// ── Flip H / V ─────────────────────────────────────────────────
// Mirror the selection around its common bounding-box center axis.
// Implemented as a CSS-like scale via the layer.scale_x / scale_y fields
// so the renderer applies an SVG transform; for layers without scale,
// fall back to mirroring x/width math around the bbox center.

export function flipHorizontal(state: StateManager): void {
  const layers = state.getSelectedLayers();
  if (layers.length === 0) return;
  const bb = unionBounds(layers);
  for (const l of layers) {
    const b = getLayerBounds(l);
    const newX = bb.x + (bb.x + bb.width - (b.x + b.width));
    const flipped = !l.flip_h;
    state.updateLayer(l.id, {
      x: Math.round(newX),
      flip_h: flipped,
    } as Partial<Layer>);
  }
}

export function flipVertical(state: StateManager): void {
  const layers = state.getSelectedLayers();
  if (layers.length === 0) return;
  const bb = unionBounds(layers);
  for (const l of layers) {
    const b = getLayerBounds(l);
    const newY = bb.y + (bb.y + bb.height - (b.y + b.height));
    const flipped = !l.flip_v;
    state.updateLayer(l.id, {
      y: Math.round(newY),
      flip_v: flipped,
    } as Partial<Layer>);
  }
}

function unionBounds(layers: Layer[]): Bounds {
  const bs = layers.map(getLayerBounds);
  const minX = Math.min(...bs.map(b => b.x));
  const minY = Math.min(...bs.map(b => b.y));
  const maxX = Math.max(...bs.map(b => b.x + b.width));
  const maxY = Math.max(...bs.map(b => b.y + b.height));
  return { x: minX, y: minY, width: maxX - minX, height: maxY - minY };
}
