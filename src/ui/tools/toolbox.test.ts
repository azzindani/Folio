import { describe, it, expect, beforeEach } from 'vitest';
import { ToolboxManager } from './toolbox';
import { StateManager } from '../../editor/state';

function makeContainer(): HTMLElement {
  const el = document.createElement('div');
  document.body.appendChild(el);
  return el;
}

describe('ToolboxManager', () => {
  let state: StateManager;
  let container: HTMLElement;

  beforeEach(() => {
    state = new StateManager();
    container = makeContainer();
  });

  it('builds tool buttons inside container', () => {
    new ToolboxManager(container, state);
    const btns = container.querySelectorAll('.tool-btn');
    expect(btns.length).toBeGreaterThan(0);
  });

  it('creates group separators between tool groups', () => {
    new ToolboxManager(container, state);
    const seps = container.querySelectorAll('.tool-section-sep');
    expect(seps.length).toBeGreaterThan(0);
  });

  it('first button has select tool data attribute', () => {
    new ToolboxManager(container, state);
    const first = container.querySelector<HTMLButtonElement>('[data-tool="select"]');
    expect(first).toBeTruthy();
  });

  it('clicking a tool button updates activeTool in state', () => {
    new ToolboxManager(container, state);
    const rectBtn = container.querySelector<HTMLButtonElement>('[data-tool="rect"]');
    expect(rectBtn).toBeTruthy();
    rectBtn!.click();
    expect(state.get().activeTool).toBe('rect');
  });

  it('active button has "active" class matching current activeTool', () => {
    new ToolboxManager(container, state);
    state.set('activeTool', 'text', false);
    const textBtn = container.querySelector<HTMLButtonElement>('[data-tool="text"]');
    expect(textBtn?.classList.contains('active')).toBe(true);
  });

  it('only the active tool button has "active" class', () => {
    new ToolboxManager(container, state);
    state.set('activeTool', 'circle', false);
    // On the bar, one button reads active; its flyout row agrees.
    const onBar = container.querySelectorAll('.tool-btn.active:not(.tool-fly-item)');
    expect(onBar.length).toBe(1);
    expect((onBar[0] as HTMLButtonElement).dataset.tool).toBe('circle');
    for (const b of container.querySelectorAll<HTMLButtonElement>('.tool-btn.active')) expect(b.dataset.tool).toBe('circle');
  });

  it('the six shapes are one bar button plus a flyout', () => {
    new ToolboxManager(container, state);
    const bar = [...container.querySelectorAll<HTMLElement>('.tool-btn:not(.tool-fly-item)')].map(b => b.dataset.tool);
    expect(bar.filter(t => ['rect', 'circle', 'polygon', 'star', 'line', 'arrow'].includes(t ?? ''))).toEqual(['rect']);
    const fly = [...container.querySelectorAll<HTMLElement>('.tool-flyout .tool-fly-item')].map(b => b.dataset.tool);
    expect(fly).toEqual(['rect', 'circle', 'polygon', 'star', 'line', 'arrow']);
  });

  it('the caret opens the flyout; picking a shape closes it and the bar shows that shape', () => {
    new ToolboxManager(container, state);
    const fly = container.querySelector<HTMLElement>('.tool-flyout');
    container.querySelector<HTMLElement>('.tool-caret')?.click();
    expect(fly?.hidden).toBe(false);
    container.querySelector<HTMLElement>('.tool-fly-item[data-tool="star"]')?.click();
    expect(fly?.hidden).toBe(true);
    expect(state.get().activeTool).toBe('star');
    const main = container.querySelector<HTMLElement>('.tool-shape-main');
    expect(main?.dataset.tool).toBe('star');
    // and clicking the bar button again picks the shape it now shows
    state.set('activeTool', 'select', false);
    main?.click();
    expect(state.get().activeTool).toBe('star');
  });

  it('tooltips only promise keys that are bound, one tool per key', () => {
    new ToolboxManager(container, state);
    // keyboard.ts binds exactly these plain keys to tools.
    const BOUND: Record<string, string> = { V: 'select', H: 'hand', R: 'rect', C: 'circle', L: 'line', P: 'pen', F: 'frame', T: 'text', I: 'eyedropper' };
    const claimed = [...container.querySelectorAll<HTMLElement>('.tool-btn:not(.tool-shape-main)')]
      .map(b => [/\(([A-Z])\)$/.exec(b.title)?.[1], b.dataset.tool] as const)
      .filter((p): p is readonly [string, string | undefined] => Boolean(p[0]));
    for (const [key, tool] of claimed) expect(BOUND[key], `tooltip promises ${key} for ${tool}`).toBe(tool);
    expect(new Set(claimed.map(c => c[0])).size).toBe(claimed.length);
  });

  it('deactivates previous tool when new tool selected', () => {
    new ToolboxManager(container, state);
    state.set('activeTool', 'rect', false);
    state.set('activeTool', 'circle', false);
    const rectBtn = container.querySelector<HTMLButtonElement>('[data-tool="rect"]');
    expect(rectBtn?.classList.contains('active')).toBe(false);
  });
});
