import { describe, it, expect, vi, afterEach } from 'vitest';
import { StateManager } from './state';
import type { DesignSpec } from '../schema/types';

const design = (): DesignSpec => ({
  _protocol: 'design/v1',
  meta: { id: 'd', name: 'D', type: 'poster', created: '', modified: '' },
  document: { width: 100, height: 100, unit: 'px' },
  layers: [{ id: 'a', type: 'rect', z: 0, x: 0, y: 0, width: 10, height: 10 }],
} as unknown as DesignSpec);

describe('StateManager — settled subscriptions', () => {
  afterEach(() => { vi.useRealTimers(); });

  it('a settled listener skips mid-drag edits and hears them once on release', () => {
    const sm = new StateManager();
    sm.set('design', design(), false);
    const live = vi.fn(), settled = vi.fn();
    sm.subscribe(live);
    sm.subscribe(settled, { settled: true });
    sm.beginInteraction();
    expect(sm.isInteracting()).toBe(true);
    for (let i = 1; i <= 5; i++) sm.updateLayer('a', { x: i }, false);
    expect(live).toHaveBeenCalledTimes(5);
    expect(settled).not.toHaveBeenCalled();
    vi.useFakeTimers();
    window.dispatchEvent(new Event('pointerup'));
    vi.runAllTimers();
    expect(sm.isInteracting()).toBe(false);
    expect(settled).toHaveBeenCalledTimes(1);
    expect(settled.mock.calls[0]?.[1]).toContain('design');
    expect(live).toHaveBeenCalledTimes(5); // the live ones already heard every move
  });

  it('a drag with no release (a programmatic edit) settles on its own', () => {
    vi.useFakeTimers();
    const sm = new StateManager();
    sm.set('design', design(), false);
    const settled = vi.fn();
    sm.subscribe(settled, { settled: true });
    sm.beginInteraction();
    sm.updateLayer('a', { x: 3 }, false);
    expect(settled).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1000);
    expect(settled).toHaveBeenCalledTimes(1);
  });

  it('changes other than the design still reach settled listeners at once', () => {
    const sm = new StateManager();
    sm.set('design', design(), false);
    const settled = vi.fn();
    sm.subscribe(settled, { settled: true });
    sm.beginInteraction();
    sm.set('selectedLayerIds', ['a'], false);
    expect(settled).toHaveBeenCalledWith(expect.anything(), ['selectedLayerIds']);
    sm.settle();
  });

  it('outside a drag nothing is deferred', () => {
    const sm = new StateManager();
    sm.set('design', design(), false);
    const settled = vi.fn();
    sm.subscribe(settled, { settled: true });
    sm.updateLayer('a', { x: 7 });
    expect(settled).toHaveBeenCalledTimes(1);
  });
});
