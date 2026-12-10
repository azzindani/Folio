// Asset explorer — putting an asset onto the canvas.
//
// The one place the file manager stops being a file manager and becomes part of
// the editor. Kept separate because it is the only code here that knows what a
// design layer is.
import type { StateManager } from '../../editor/state';
import type { Layer } from '../../schema/types';
import type { AssetRow } from './asset-explorer-io';
import { PLACE_EVENT, type PlaceDetail } from '../../editor/asset-drop';

let insertCounter = 0;

/**
 * Add an image asset as a layer: centred, scaled to fit, on top.
 *
 * 60% of the canvas is the largest an unplanned drop should ever be — big
 * enough to see and work with, small enough that it never covers the design you
 * were dropping it onto.
 *
 * Fonts and docs are skipped: they have no visual form to place. `quiet`
 * suppresses the toast when placing a whole selection, so twenty files do not
 * mean twenty notifications.
 */
export function placeAsset(state: StateManager, a: AssetRow, quiet = false, at: { x: number; y: number } | null = null): void {
  if (a.kind === 'fonts' || a.kind === 'docs' || a.kind === 'audio') return;
  const design = state.get().design;
  if (!design) return;

  const docW = design.document.width, docH = design.document.height;
  const w = a.width ?? 600, h = a.height ?? 400;
  const scale = Math.min(1, (docW * 0.6) / w, (docH * 0.6) / h);
  const lw = Math.round(w * scale), lh = Math.round(h * scale);
  const maxZ = Math.max(0, ...state.getCurrentLayers().map(l => l.z));
  const id = `${a.id}-${++insertCounter}`;

  // A clip places as a video layer at its own aspect; it plays from 0 and the clip track trims it.
  state.addLayer({
    id, type: a.kind === 'video' ? 'video' : 'image', z: maxZ + 1,
    // Dropped: centred on the drop point, kept on the page. Otherwise centred.
    x: Math.round(at ? clamp(at.x - lw / 2, 0, docW - lw) : (docW - lw) / 2),
    y: Math.round(at ? clamp(at.y - lh / 2, 0, docH - lh) : (docH - lh) / 2),
    width: lw, height: lh,
    src: a.path, fit: 'cover',
    ...(a.alt ? { alt: a.alt } : {}),
    ...(a.kind === 'video' && a.duration_ms ? { video: { offset_ms: 0, duration_ms: a.duration_ms } } : {}),
  } as unknown as Layer);
  state.set('selectedLayerIds', [id]);

  if (!quiet) {
    void import('../../utils/toast').then(({ showToast }) =>
      showToast(`Placed ${a.path.split('/').pop() ?? a.path}`, 'success'));
  }
}

const clamp = (v: number, lo: number, hi: number): number => Math.max(lo, Math.min(hi, v));

/** Design coordinates under a screen point, read off the rendered page. */
export function designPoint(clientX: number, clientY: number, docW: number, docH: number): { x: number; y: number } | null {
  const svg = document.querySelector('.canvas-svg-container svg');
  const r = svg?.getBoundingClientRect();
  if (!r || !r.width || !r.height) return null;
  return { x: ((clientX - r.left) / r.width) * docW, y: ((clientY - r.top) / r.height) * docH };
}

/** Place the assets a drop on the canvas names, each at the drop point. */
export function onCanvasDrop(rowsFor: (paths: string[]) => AssetRow[], state: StateManager): void {
  document.addEventListener(PLACE_EVENT, ev => {
    const d = (ev as CustomEvent<PlaceDetail>).detail;
    const design = state.get().design;
    if (!d || !design) return;
    const at = designPoint(d.clientX, d.clientY, design.document.width, design.document.height);
    const rows = rowsFor(d.paths);
    rows.forEach((a, i) => placeAsset(state, a, rows.length > 1, at ? { x: at.x + i * 24, y: at.y + i * 24 } : null));
  });
}
