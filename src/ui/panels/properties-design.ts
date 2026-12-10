// The inspector with nothing selected: the DESIGN is what you are editing.
//
// Split out of properties-panel.ts. It used to be a read-only fact sheet (name,
// type, size, layer counts) while the theme picker sat in the top bar and the
// canvas size was a status-bar dialog. They are properties of the design, so
// they live here now, editable: the name, the size (opens the resize dialog,
// which handles pins and aspect), and the theme.
import type { StateManager } from '../../editor/state';
import { BUILTIN_THEMES } from '../../themes/builtin';
import { sc } from '../../utils/shortcut';

const esc = (s: string): string =>
  String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c] ?? c));

/** Which built-in theme the state holds, by identity, then by name. */
export function currentThemeId(theme: { name?: string } | null): string {
  if (!theme) return '';
  for (const [id, t] of Object.entries(BUILTIN_THEMES)) if (t === theme) return id;
  for (const [id, t] of Object.entries(BUILTIN_THEMES)) if (theme.name && t.name === theme.name) return id;
  return '';
}

/** Markup for the Design section. Pure — wireDesignPanel binds it. */
export function designPanelMarkup(state: StateManager): string {
  const { design, currentPageIndex, theme } = state.get();
  if (!design) return `<div class="prop-empty-hint">No design loaded</div>`;
  const pageCount = design.pages?.length ?? 1;
  const layerCount = state.getCurrentLayers().length;
  const totalLayers = (design.pages ?? [{ layers: design.layers ?? [] }]).reduce((s, p) => s + (p.layers?.length ?? 0), 0);
  const pageLabel = design.pages?.[currentPageIndex]?.label ?? `Page ${currentPageIndex + 1}`;
  const { width, height } = design.document;
  const themeId = currentThemeId(theme);
  const themes = `<option value=""${themeId ? '' : ' selected'}>Design's own</option>`
    + Object.entries(BUILTIN_THEMES).map(([id, t]) =>
      `<option value="${esc(id)}"${id === themeId ? ' selected' : ''}>${esc(t.name ?? id)}</option>`).join('');
  return `
    <div class="prop-empty">
      <div class="prop-section">
        <div class="prop-section-header">Design</div>
        <div class="prop-section-body pd-body">
          <label class="pf-row"><span class="pf-l">Name</span><input class="pd-name" type="text" value="${esc(design.meta.name)}" spellcheck="false"></label>
          <div class="pf-row"><span class="pf-l">Size</span><button class="pd-size" type="button" title="Resize the canvas">${width} × ${height}<span class="pd-dim">${esc(design.document.unit ?? 'px')}</span></button></div>
          <label class="pf-row"><span class="pf-l">Theme</span><select class="pd-theme" aria-label="Design theme">${themes}</select></label>
          <div class="pf-row"><span class="pf-l">Type</span><span class="pd-val">${esc(design.meta.type ?? 'design')}</span></div>
          ${pageCount > 1
            ? `<div class="pf-row"><span class="pf-l">Page</span><span class="pd-val">${esc(String(pageLabel))} <span class="pd-dim">${currentPageIndex + 1}/${pageCount}</span></span></div>
               <div class="pf-row"><span class="pf-l">Layers</span><span class="pd-val">${layerCount} <span class="pd-dim">of ${totalLayers}</span></span></div>`
            : `<div class="pf-row"><span class="pf-l">Layers</span><span class="pd-val">${layerCount}</span></div>`}
        </div>
      </div>
      <div class="prop-empty-hint">Click a layer to edit it · <kbd>${sc('⌘K')}</kbd> for every command</div>
    </div>`;
}

/** Bind the Design section's controls. */
export function wireDesignPanel(root: HTMLElement, state: StateManager): void {
  const name = root.querySelector<HTMLInputElement>('.pd-name');
  name?.addEventListener('change', () => {
    const design = state.get().design;
    const v = name.value.trim();
    if (!design || !v || v === design.meta.name) return;
    state.set('design', { ...design, meta: { ...design.meta, name: v } });
  });
  name?.addEventListener('keydown', e => { if (e.key === 'Enter') name.blur(); });
  // The status bar owns the resize dialog (pins, aspect presets); reuse it.
  root.querySelector('.pd-size')?.addEventListener('click', () => document.getElementById('canvas-resize')?.click());
  const theme = root.querySelector<HTMLSelectElement>('.pd-theme');
  theme?.addEventListener('change', () => {
    const t = BUILTIN_THEMES[theme.value];
    state.set('theme', t ?? null);
  });
}
