// Folio editor — selection actions shared by KeyboardManager, the canvas
// context menu, and panel buttons. Extracted from keyboard.ts so every
// surface drives the SAME implementation.
import { StateManager } from './state';
import type { Layer } from '../schema/types';
import { loadParser } from '../schema/parser-lazy';
import { resolveLayers, sourceOptions, carriesRule } from '../renderer/resolve-source';
import { flatVideo, rippleDelete, splitAtPlayhead } from '../ui/panels/timeline-clips';
import type { RowTiming } from './motion-pose';

let duplicateCounter = 0;
let groupCounter = 0;

/** Delete the selection — one undo step. A clip on a main track takes its gap with it (timeline-clips.ts rippleDelete). */
export function deleteSelected(state: StateManager): void {
  const ids = state.get().selectedLayerIds;
  const ripple = rippleDelete(flatVideo(state.getCurrentLayers()), ids);
  state.removeLayers(ids);
  // Recorded with the removal: one undo puts the clip back and the track where it was.
  if (ripple.size) state.updateLayers(ripple, false);
  state.set('selectedLayerIds', []);
}

/** S: cut the selected clip — or the top clip under the playhead — at the playhead. */
export function splitClipAt(state: StateManager, playhead: number, rows: Map<string, RowTiming> | null): boolean {
  const selected = state.getSelectedLayers().find(l => l.type === 'video');
  return splitAtPlayhead(state, playhead, rows, selected?.id);
}

export function duplicateSelected(state: StateManager): void {
  const layers = state.getSelectedLayers();
  for (const layer of layers) {
    const clone = {
      ...layer,
      id: `${layer.id}-copy-${++duplicateCounter}`,
      x: (layer.x ?? 0) + 20,
      y: (layer.y ?? 0) + 20,
      z: layer.z + 1,
    };
    state.addLayer(clone);
  }
}

export function adjustZ(state: StateManager, delta: number): void {
  const ids = state.get().selectedLayerIds;
  for (const id of ids) {
    const layer = state.getCurrentLayers().find(l => l.id === id);
    if (layer) state.updateLayer(id, { z: layer.z + delta * 10 });
  }
}

export function copySelected(state: StateManager): void {
  const layers = state.getSelectedLayers();
  if (layers.length === 0) return;
  // The parser is normally loaded by now (preloaded once a design is up); the await is a microtask.
  void loadParser().then(({ serializeYAML }) => navigator.clipboard?.writeText(serializeYAML(layers.length === 1 ? layers[0] : layers)))
    .catch(() => {/* clipboard not available */});
}

export function pasteFromClipboard(state: StateManager): void {
  navigator.clipboard?.readText().then(async text => {
    const { parseYAML } = await loadParser();
    try {
      const parsed = parseYAML<Layer[] | Layer>(text);
      const rawLayers: Layer[] = Array.isArray(parsed) ? parsed : [parsed];
      const newIds: string[] = [];
      for (const layer of rawLayers) {
        if (typeof layer !== 'object' || !layer || !('type' in layer)) continue;
        const newId = `${layer.id}-paste-${++duplicateCounter}`;
        newIds.push(newId);
        state.addLayer({ ...layer, id: newId, x: (layer.x ?? 0) + 20, y: (layer.y ?? 0) + 20 } as Layer);
      }
      if (newIds.length > 0) state.set('selectedLayerIds', newIds);
    } catch {
      // Invalid clipboard content — ignore
    }
  }).catch(() => {/* clipboard not available */});
}

export function groupSelected(state: StateManager): void {
  const layers = state.getSelectedLayers();
  if (layers.length < 2) return;
  const maxZ = Math.max(...layers.map(l => l.z));
  const groupId = `group-${++groupCounter}`;
  const minX = Math.min(...layers.map(l => l.x ?? 0));
  const minY = Math.min(...layers.map(l => l.y ?? 0));
  const maxX = Math.max(...layers.map(l => (l.x ?? 0) + (typeof l.width  === 'number' ? l.width  : 0)));
  const maxY = Math.max(...layers.map(l => (l.y ?? 0) + (typeof l.height === 'number' ? l.height : 0)));
  const groupLayer: Layer = {
    id: groupId,
    type: 'group',
    z: maxZ,
    x: minX,
    y: minY,
    width: maxX - minX,
    height: maxY - minY,
    layers: layers,
  } as unknown as Layer;

  for (const l of layers) state.removeLayer(l.id);
  state.addLayer(groupLayer);
  state.set('selectedLayerIds', [groupId]);
}

export function ungroupSelected(state: StateManager): void {
  const selected = state.getSelectedLayers();
  const groups = selected.filter(l => l.type === 'group');
  for (const group of groups) {
    const children: Layer[] = (group as unknown as { layers: Layer[] }).layers ?? [];
    state.removeLayer(group.id);
    for (const child of children) state.addLayer(child);
  }
  if (groups.length > 0) {
    const childIds = groups.flatMap(g => ((g as unknown as { layers: Layer[] }).layers ?? []).map((l: Layer) => l.id));
    state.set('selectedLayerIds', childIds);
  }
}

/**
 * Detach: bake the selection's rules — source formulas, a gallery, a motion
 * rule — into the literal values, cells and keys they draw, so they can be
 * edited by hand. The same step every render runs (resolve-source), so nothing
 * moves; one undo puts the rules back.
 */
export function detachSelected(state: StateManager): void {
  const { design, currentPageIndex } = state.get();
  if (!design) return;
  const opts = sourceOptions(design, design.pages?.[currentPageIndex]);
  const ruled = state.getSelectedLayers().filter(carriesRule);
  let first = true;
  for (const l of ruled) {
    const baked = resolveLayers([l], opts)[0];
    if (!baked || baked === l) continue;
    const o = baked as unknown as Record<string, unknown>;
    // The first write records the undo: one step puts every rule back.
    state.updateLayer(l.id, { ...baked, formulas: o['formulas'], gallery: undefined } as Partial<Layer>, first);
    first = false;
  }
}

export function toggleLockSelected(state: StateManager): void {
  const layers = state.getSelectedLayers();
  if (layers.length === 0) return;
  const anyUnlocked = layers.some(l => !(l as { locked?: boolean }).locked);
  for (const l of layers) state.updateLayer(l.id, { locked: anyUnlocked } as Partial<Layer>);
}

/**
 * Send to the very front / back, rather than one step at a time.
 *
 * `adjustZ` nudges by ±10, which is right for "just above that other thing"
 * and useless for "put this on top of everything" — with a deep stack you are
 * pressing a shortcut ten times and counting.
 */
export function bringToFront(state: StateManager): void {
  const ids = state.get().selectedLayerIds;
  if (!ids.length) return;
  const top = Math.max(...state.getCurrentLayers().map(l => l.z ?? 0), 0);
  // Preserve the selection's own front-to-back order as it moves up.
  const ordered = state.getSelectedLayers().slice().sort((a, b) => (a.z ?? 0) - (b.z ?? 0));
  ordered.forEach((l, i) => state.updateLayer(l.id, { z: top + 1 + i }));
}

export function sendToBack(state: StateManager): void {
  const ids = state.get().selectedLayerIds;
  if (!ids.length) return;
  const bottom = Math.min(...state.getCurrentLayers().map(l => l.z ?? 0), 0);
  const ordered = state.getSelectedLayers().slice().sort((a, b) => (b.z ?? 0) - (a.z ?? 0));
  ordered.forEach((l, i) => state.updateLayer(l.id, { z: bottom - 1 - i }));
}

/** Copy, then delete — the clipboard half is shared with copySelected. */
export function cutSelected(state: StateManager): void {
  if (!state.get().selectedLayerIds.length) return;
  copySelected(state);
  deleteSelected(state);
}

/**
 * Hide/show every selected layer, driven by the FIRST one's state so a mixed
 * selection lands somewhere predictable instead of each layer toggling to the
 * opposite of whatever it happened to be.
 */
export function toggleVisibilitySelected(state: StateManager): void {
  const layers = state.getSelectedLayers();
  if (!layers.length) return;
  const hide = (layers[0] as { visible?: boolean }).visible !== false;
  for (const l of layers) state.updateLayer(l.id, { visible: !hide } as Partial<Layer>);
}
