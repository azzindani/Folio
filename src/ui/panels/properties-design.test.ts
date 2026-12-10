import { describe, it, expect } from 'vitest';
import { StateManager } from '../../editor/state';
import { BUILTIN_THEMES } from '../../themes/builtin';
import type { DesignSpec } from '../../schema/types';
import { designPanelMarkup, wireDesignPanel, currentThemeId } from './properties-design';

// Nothing selected → the inspector edits the DESIGN: name, size, theme. The
// theme picker used to sit in the top bar showing the first built-in theme
// whatever the design actually used.

function setup(): { state: StateManager; root: HTMLElement } {
  const state = new StateManager();
  state.set('design', {
    _protocol: 'design/v1', meta: { id: 't', name: 'Poster', type: 'poster', created: '', modified: '' },
    document: { width: 1080, height: 1350, unit: 'px', dpi: 96 }, layers: [],
  } as unknown as DesignSpec);
  const root = document.createElement('div');
  root.innerHTML = designPanelMarkup(state);
  wireDesignPanel(root, state);
  return { state, root };
}

describe('Design panel', () => {
  it('shows name, size and theme as controls', () => {
    const { root } = setup();
    expect(root.querySelector<HTMLInputElement>('.pd-name')?.value).toBe('Poster');
    expect(root.querySelector('.pd-size')?.textContent).toContain('1080 × 1350');
    expect(root.querySelectorAll('.pd-theme option').length).toBe(Object.keys(BUILTIN_THEMES).length + 1);
  });

  it('with no theme applied it says so, instead of naming the first one', () => {
    const { root } = setup();
    expect(root.querySelector<HTMLSelectElement>('.pd-theme')?.value).toBe('');
  });

  it('picking a theme applies it; the design\'s own clears it', () => {
    const { state, root } = setup();
    const sel = root.querySelector<HTMLSelectElement>('.pd-theme');
    const id = Object.keys(BUILTIN_THEMES)[1] ?? '';
    if (!sel) throw new Error('no theme select');
    sel.value = id;
    sel.dispatchEvent(new Event('change'));
    expect(currentThemeId(state.get().theme)).toBe(id);
    sel.value = '';
    sel.dispatchEvent(new Event('change'));
    expect(state.get().theme).toBeNull();
  });

  it('renaming writes meta.name', () => {
    const { state, root } = setup();
    const name = root.querySelector<HTMLInputElement>('.pd-name');
    if (!name) throw new Error('no name input');
    name.value = 'Launch poster';
    name.dispatchEvent(new Event('change'));
    expect(state.get().design?.meta.name).toBe('Launch poster');
  });
});
