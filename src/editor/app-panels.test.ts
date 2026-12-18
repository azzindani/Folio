import { describe, it, expect, vi } from 'vitest';
import { StateManager } from './state';

vi.mock('./lazy-panels', () => ({ marker: 'panels-chunk' }));

describe('StateManager.catchUp', () => {
  it('hands only the listeners added inside build the current state, once', () => {
    const state = new StateManager();
    const old = vi.fn();
    state.subscribe(old);
    const late = vi.fn();
    const out = state.catchUp(() => { state.subscribe(late); return 7; });
    expect(out).toBe(7);
    expect(old).not.toHaveBeenCalled();
    expect(late).toHaveBeenCalledTimes(1);
    expect(late.mock.calls[0]?.[1]).toEqual(expect.arrayContaining(['design', 'selectedLayerIds', 'currentPageIndex']));
  });

  it('a late listener that throws does not break the build', () => {
    const state = new StateManager();
    expect(() => state.catchUp(() => state.subscribe(() => { throw new Error('boom'); }))).not.toThrow();
  });
});

describe('deferPanel', () => {
  it('builds nothing until asked, then each panel exactly once with the chunk', async () => {
    const { deferPanel, buildDeferredPanels } = await import('./app-panels');
    const state = new StateManager();
    const seen: unknown[] = [];
    deferPanel(null, state, m => { seen.push((m as unknown as { marker: string }).marker); });
    deferPanel(null, state, m => { seen.push((m as unknown as { marker: string }).marker); });
    expect(seen).toEqual([]);
    await buildDeferredPanels();
    expect(seen).toEqual(['panels-chunk', 'panels-chunk']);
    await buildDeferredPanels();
    expect(seen).toHaveLength(2);
  });

  it('a panel built late is caught up with the design already loaded', async () => {
    const { deferPanel, buildDeferredPanels } = await import('./app-panels');
    const state = new StateManager();
    state.set('currentPageIndex', 3);
    let got = -1;
    deferPanel(null, state, () => { state.subscribe(s => { got = s.currentPageIndex; }); });
    await buildDeferredPanels();
    expect(got).toBe(3);
  });
});
