/**
 * Panels built when first needed instead of at boot.
 *
 * Their code is one chunk (lazy-panels.ts). Each panel is built the first time
 * its container is shown, or when buildDeferredPanels runs — on a phone, once
 * the opened design is on screen and the thread is idle; elsewhere at boot, so
 * a desktop's panels are there when the editor reports ready. A panel built
 * after the design arrived is handed the current state (StateManager.catchUp).
 */
import type { StateManager } from './state';
import { debug } from '../utils/debug';
import { loadParser } from '../schema/parser-lazy';

export type Panels = typeof import('./lazy-panels');

let chunk: Promise<Panels> | null = null;
export const loadPanels = (): Promise<Panels> => (chunk ??= import('./lazy-panels'));

const pending = new Set<() => Promise<void>>();

/** Build with `build` the first time `el` has a size (shown), or when buildDeferredPanels runs. `el` null: the latter only. */
export function deferPanel(el: Element | null, state: StateManager, build: (m: Panels) => void): void {
  let done = false;
  let ro: ResizeObserver | null = null;
  const run = async (): Promise<void> => {
    if (done) return;
    done = true;
    ro?.disconnect();
    pending.delete(run);
    try {
      const m = await loadPanels();
      state.catchUp(() => build(m));
    } catch (err) { debug.error('panels', 'a deferred panel failed to build', err); }
  };
  pending.add(run);
  if (!el || typeof ResizeObserver === 'undefined') return;
  // Width, not height: a shown panel whose content is not built yet is 0 tall.
  ro = new ResizeObserver(entries => { if (entries.some(e => e.contentRect.width > 0)) void run(); });
  ro.observe(el);
}

/** Build every panel still waiting; resolves once they all exist. */
export function buildDeferredPanels(): Promise<void> {
  void loadParser().catch(() => undefined); // saves, pastes and file opens then never wait for it
  return Promise.all([...pending].map(run => run())).then(() => undefined);
}

/** Phone: build the rest once the first design is on screen and the thread is idle (5 s cap if none arrives). */
export function buildDeferredAfterFirstDesign(state: StateManager): void {
  let started = false;
  const go = (): void => {
    if (started) return;
    started = true;
    unsubscribe();
    const idle = (globalThis as { requestIdleCallback?: (cb: () => void, o?: { timeout: number }) => number }).requestIdleCallback;
    const later = (): void => { if (idle) idle(() => void buildDeferredPanels(), { timeout: 3000 }); else setTimeout(() => void buildDeferredPanels(), 500); };
    requestAnimationFrame(() => setTimeout(later, 0));
  };
  const unsubscribe = state.subscribe((s, keys) => { if (keys.includes('design') && s.design) go(); });
  if (state.get().design) go(); else setTimeout(go, 5000);
}
