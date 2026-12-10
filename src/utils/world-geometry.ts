// Where a layer really sits on the canvas once every rotation above it is applied.
//
// Group children are stored in canvas coordinates, but a rotated group (a tilted
// sheet of paper on a desk) turns everything inside it about the GROUP's centre,
// and a rotated layer turns about its own (renderer: applyCommonAttributes). So a
// layer's stored box is not where it is drawn. Aiming an arrow at a word on a
// tilted page, or a PDF link at a tilted URL, needs the drawn position — which
// was worked out by hand before. Pure geometry: shared by the server and editor.

export interface Pt { x: number; y: number }
export interface Box { x: number; y: number; w: number; h: number }
/** One rotation: `deg` degrees about (cx, cy), clockwise on screen like SVG rotate(). */
export interface Turn { cx: number; cy: number; deg: number }

interface Boxed { x?: number; y?: number; width?: unknown; height?: unknown; rotation?: number; layers?: unknown }

const num = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) ? v : 0);

/** A layer's own box as stored (0 for an auto size). */
export function storedBox(l: Boxed): Box {
  return { x: num(l.x), y: num(l.y), w: num(l.width), h: num(l.height) };
}

/** The rotation a layer applies to itself and its children, or null when it has none. */
export function turnOf(l: Boxed): Turn | null {
  if (!l.rotation) return null;
  const b = storedBox(l);
  return { cx: b.x + b.w / 2, cy: b.y + b.h / 2, deg: l.rotation };
}

export function turnPoint(p: Pt, t: Turn): Pt {
  const r = (t.deg * Math.PI) / 180, c = Math.cos(r), s = Math.sin(r);
  const dx = p.x - t.cx, dy = p.y - t.cy;
  return { x: t.cx + dx * c - dy * s, y: t.cy + dx * s + dy * c };
}

/**
 * Map a point given in a layer's own (stored) coordinates to the canvas: the
 * layer's own turn first, then each ancestor's from the innermost out.
 * `ancestors` runs outermost → innermost, as a walk down the tree collects them.
 */
export function toCanvas(p: Pt, layer: Boxed | null, ancestors: readonly Boxed[]): Pt {
  const chain = [layer ? turnOf(layer) : null, ...[...ancestors].reverse().map(turnOf)];
  return chain.reduce<Pt>((q, t) => (t ? turnPoint(q, t) : q), p);
}

/** The four drawn corners of a stored box (TL, TR, BR, BL) — `layer` turns it, then the ancestors. */
export function canvasCorners(box: Box, layer: Boxed | null, ancestors: readonly Boxed[]): Pt[] {
  return [{ x: box.x, y: box.y }, { x: box.x + box.w, y: box.y }, { x: box.x + box.w, y: box.y + box.h }, { x: box.x, y: box.y + box.h }]
    .map(p => toCanvas(p, layer, ancestors));
}

/** Axis-aligned box around drawn corners. */
export function boundsOf(pts: readonly Pt[]): Box {
  const xs = pts.map(p => p.x), ys = pts.map(p => p.y);
  const x = Math.min(...xs), y = Math.min(...ys);
  return { x, y, w: Math.max(...xs) - x, h: Math.max(...ys) - y };
}

/** Total rotation a layer is drawn at (its own plus every ancestor's). */
export function totalRotation(layer: Boxed, ancestors: readonly Boxed[]): number {
  return [...ancestors, layer].reduce((d, l) => d + num(l.rotation), 0);
}

/** Find a layer by id with its ancestors (outermost first), at any depth. */
export function findWithAncestors<T extends { id?: string; layers?: unknown }>(
  layers: readonly T[], id: string,
): { layer: T; ancestors: T[] } | null {
  for (const l of layers) {
    if (l.id === id) return { layer: l, ancestors: [] };
    if (Array.isArray(l.layers)) {
      const hit = findWithAncestors(l.layers as T[], id);
      if (hit) return { layer: hit.layer, ancestors: [l, ...hit.ancestors] };
    }
  }
  return null;
}

const r1 = (v: number): number => Math.round(v * 10) / 10;
/** Rounded for a tool reply. */
export function roundBox(b: Box): Box { return { x: r1(b.x), y: r1(b.y), w: r1(b.w), h: r1(b.h) }; }
export function roundPt(p: Pt): Pt { return { x: r1(p.x), y: r1(p.y) }; }
