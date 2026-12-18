import { type StateManager, type EditorState } from '../../editor/state';
import type { Page } from '../../schema/types';
import { renderPage } from '../../renderer/renderer';
import { sourceOptions } from '../../renderer/resolve-source';
import { composeTheme } from '../../styles/compose';

export class PageStrip {
  private container: HTMLElement;
  private state: StateManager;
  private strip!: HTMLDivElement;
  /** The strip's height as the ResizeObserver last saw it — read here, never measured mid-update. */
  private availH = 0;
  /** True until the ResizeObserver's first callback: render() then has no size to work with. */
  private awaitingSize = false;
  /** A page's rendered thumbnail, reused while the page object and the look (theme, overlays, size) are unchanged. */
  private thumbs = new WeakMap<Page, { look: unknown[]; w: number; h: number; svg: SVGSVGElement }>();
  /** Thumbnails waiting for an idle moment (idleFill). */
  private idleQueue: (() => void)[] = [];

  constructor(container: HTMLElement, state: StateManager) {
    this.container = container;
    this.state = state;
    this.build();
    this.state.subscribe(this.onStateChange.bind(this), { settled: true }); // no live geometry: catch up when a drag settles
  }

  private build(): void {
    this.strip = document.createElement('div');
    this.strip.className = 'page-strip';
    this.strip.style.cssText = `
      display: flex; gap: 8px; padding: 8px; overflow-x: auto;
      align-items: center; min-height: 80px;
    `;
    this.container.appendChild(this.strip);

    // Thumbnails are sized from the strip's height, and the first render often
    // happens while the section is still display:none (height 0) — so re-render
    // when the real height arrives, and again if the strip is dragged taller.
    if (typeof ResizeObserver !== 'undefined') {
      // No clientHeight seed: read at construction it forced a ~350 ms layout of the
      // half-built editor on a phone open. render() waits for the first callback.
      let last = -1;
      this.awaitingSize = true;
      new ResizeObserver(() => {
        const h = this.container.clientHeight; // layout is fresh inside the observer: no forced layout
        this.availH = h;
        const first = this.awaitingSize;
        this.awaitingSize = false;
        if (!first && Math.abs(h - last) < 4) return;
        last = h;
        if (first || h > 0) this.render();
      }).observe(this.container);
    }
  }

  private onStateChange(state: EditorState, changedKeys: (keyof EditorState)[]): void {
    // Watch the SAME appearance keys the main canvas does (theme + the picked
    // overlay primitives) so thumbnails never drift from the viewport — a stale
    // strip after picking a palette/font/effect is the "preview isn't the same"
    // confusion.
    if (changedKeys.some(k => ['design', 'theme', 'palette', 'typePack', 'effectsPack'].includes(k as string))) {
      this.render();
    } else if (changedKeys.includes('currentPageIndex')) {
      // Changing page changes only which thumbnail is marked: restyle, do not rebuild.
      const at = this.state.get().currentPageIndex;
      [...this.strip.querySelectorAll<HTMLElement>(':scope > [data-page-thumb]')].forEach((w, i) => markActive(w, i === at));
    }
  }

  render(): void {
    if (this.awaitingSize) return; // the observer's first callback renders
    const { design, currentPageIndex } = this.state.get();
    if (!design?.pages || design.pages.length === 0) {
      this.strip.style.display = 'none';
      return;
    }

    this.strip.style.display = 'flex';
    // The strip's first fill for an open: even the active page waits for idle — the
    // canvas has just drawn that page, and drawing it twice in one task was ~100 ms of
    // a phone's open. Later fills (edits) draw it at once, so it never blinks empty.
    const first = this.strip.childElementCount === 0;
    this.strip.innerHTML = '';

    // Thumbnails are sized to the strip, not to a constant. A fixed 72px width
    // made a 4:5 page 108px tall, which a phone's 84px strip cut through the
    // middle of the label — you could see the deck but not read which page you
    // were on.
    const avail = Math.max(48, this.availH || 120);
    design.pages.forEach((page, index) => {
      const thumb = this.createThumbnail(page, index, index === currentPageIndex, design.document.width, design.document.height, avail, index === currentPageIndex && !first);
      this.strip.appendChild(thumb);
    });

    // Add "+" button
    const addBtn = document.createElement('div');
    addBtn.style.cssText = `
      min-width: 60px; height: 60px; border: 2px dashed var(--color-border);
      border-radius: var(--radius-sm); display: flex; align-items: center;
      justify-content: center; cursor: pointer; color: var(--color-text-muted);
      font-size: 20px; flex-shrink: 0;
    `;
    addBtn.textContent = '+';
    addBtn.title = 'Add page';
    addBtn.addEventListener('click', () => this.state.addPage());
    this.strip.appendChild(addBtn);
  }

  private createThumbnail(page: Page, index: number, active: boolean, docW: number, docH: number, avail = 120, drawNow = active): HTMLElement {
    const LABEL_H = 18;
    const aspect = docH / (docW || 1);
    // Fit the tallest thumbnail the strip can hold (its own height less the
    // label, the 2px border pair and the content's padding), then clamp the
    // width so a 16:9 page cannot stretch into a banner.
    const maxThumbH = Math.max(28, avail - LABEL_H - 12);
    const THUMB_W = Math.round(Math.min(96, Math.max(40, maxThumbH / (aspect || 1))));
    const THUMB_H = Math.round(THUMB_W * aspect);

    const wrapper = document.createElement('div');
    wrapper.style.cssText = `
      position: relative; flex-shrink: 0; cursor: pointer;
      border: 1px solid var(--color-border);
      border-radius: 8px;
      ${active ? 'outline: 2px solid var(--color-primary); outline-offset: 1px;' : ''}
      width: ${THUMB_W}px; height: ${THUMB_H + LABEL_H}px;
      background: var(--color-surface-2);
      display: flex; flex-direction: column; overflow: hidden;
    `;
    wrapper.title = page.label ?? `Page ${index + 1}`;
    wrapper.dataset['pageThumb'] = String(index);

    // SVG thumbnail
    const svgWrap = document.createElement('div');
    svgWrap.style.cssText = `
      width: ${THUMB_W}px; height: ${THUMB_H}px; overflow: hidden;
      flex-shrink: 0; background: var(--color-surface-2); position: relative;
    `;

    // The current page draws now; the others when the main thread is idle,
    // so opening a deck shows its canvas before its strip (page-strip idle fill).
    // A slot a newer render has already replaced (detached) is skipped.
    if (drawNow || !this.idleFill(() => { if (svgWrap.isConnected) this.fillThumb(svgWrap, page, THUMB_W, THUMB_H, docW, docH); })) {
      this.fillThumb(svgWrap, page, THUMB_W, THUMB_H, docW, docH);
    }

    // Page label
    const label = document.createElement('div');
    label.dataset['pageLabel'] = '';
    label.style.cssText = `
      height: ${LABEL_H}px; line-height: ${LABEL_H}px; font-size: 10px; text-align: left;
      color: var(--color-text-muted); white-space: nowrap; overflow: hidden;
      text-overflow: ellipsis; padding: 0 6px; flex-shrink: 0;
      background: var(--color-surface);
      ${active ? 'color: var(--color-text); font-weight: 600;' : ''}
    `;
    // A thumbnail too narrow for its name shows its number; the name is the title tooltip.
    label.textContent = page.label && THUMB_W >= 80 ? `${index + 1}  ${page.label}` : `${index + 1}`;
    if (THUMB_W < 80) label.style.textAlign = 'center';

    wrapper.appendChild(svgWrap);
    wrapper.appendChild(label);

    wrapper.addEventListener('click', () => {
      this.state.set('currentPageIndex', index, false);
    });

    // Right-click context menu for rename/delete
    wrapper.addEventListener('contextmenu', (e) => {
      e.preventDefault();
      this.openPageContextMenu(e, index);
    });

    return wrapper;
  }

  /** Draw (or reuse) one page's thumbnail into its slot. */
  private fillThumb(svgWrap: HTMLElement, page: Page, THUMB_W: number, THUMB_H: number, docW: number, docH: number): void {
    try {
      const { theme, palette, typePack, effectsPack, design } = this.state.get();
      // Compose the theme with the picked overlays exactly like the main canvas
      // (composeTheme returns the base theme by reference when nothing is picked),
      // so a thumbnail always matches the viewport for the same page.
      // Every input of the render besides the page itself: a page object an edit did not touch is reused.
      const source = design ? sourceOptions(design, page) : undefined;
      const look = [theme, palette, typePack, effectsPack, design?.document, JSON.stringify(source ?? null)];
      const hit = this.thumbs.get(page);
      let svg: SVGSVGElement;
      if (hit && hit.w === THUMB_W && hit.h === THUMB_H && hit.look.length === look.length && hit.look.every((v, i) => v === look[i])) {
        svg = hit.svg;
      } else {
        const composed = theme
          ? composeTheme(theme, { palette: palette ?? undefined, typePack: typePack ?? undefined, effectsPack: effectsPack ?? undefined })
          : undefined;
        svg = renderPage(page.layers ?? [], docW, docH, { theme: composed, stillScripts: true, ...(source ? { source } : {}) });
        this.thumbs.set(page, { look, w: THUMB_W, h: THUMB_H, svg });
      }
      svg.setAttribute('width', String(THUMB_W));
      svg.setAttribute('height', String(THUMB_H));
      svg.style.display = 'block';
      svg.style.pointerEvents = 'none';
      svgWrap.appendChild(svg);
    } catch {
      // Render failed — show blank thumbnail
      svgWrap.style.background = 'var(--color-surface-3)';
    }

  }

  /**
   * Run `fill` when the browser is idle, in page order. False where there is no
   * idle callback (tests, old browsers): the caller draws at once.
   */
  private idleFill(fill: () => void): boolean {
    const ric = (globalThis as { requestIdleCallback?: (cb: () => void, o?: { timeout: number }) => number }).requestIdleCallback;
    if (!ric) return false;
    this.idleQueue.push(fill);
    if (this.idleQueue.length === 1) {
      const step = (): void => {
        const next = this.idleQueue.shift();
        next?.();
        if (this.idleQueue.length) ric(step, { timeout: 500 });
      };
      ric(step, { timeout: 500 });
    }
    return true;
  }

  private openPageContextMenu(e: MouseEvent, pageIndex: number): void {
    const existing = document.querySelector('.page-context-menu');
    existing?.remove();

    const menu = document.createElement('div');
    menu.className = 'page-context-menu';
    menu.style.cssText = `
      position: fixed; left: ${e.clientX}px; top: ${e.clientY}px;
      background: var(--color-surface-2); border: 1px solid var(--color-border);
      border-radius: var(--radius-sm); box-shadow: var(--shadow-md);
      z-index: 500; min-width: 140px; overflow: hidden; font-size: 12px;
    `;

    const item = (label: string, action: () => void) => {
      const btn = document.createElement('button');
      btn.textContent = label;
      btn.style.cssText = `
        display: block; width: 100%; padding: 6px 12px; border: none;
        background: transparent; color: var(--color-text); cursor: pointer;
        text-align: left; font-size: 12px;
      `;
      btn.addEventListener('mouseenter', () => { btn.style.background = 'var(--color-surface-3)'; });
      btn.addEventListener('mouseleave', () => { btn.style.background = 'transparent'; });
      btn.addEventListener('click', () => { menu.remove(); action(); });
      return btn;
    };

    const pageCount = this.state.get().design?.pages?.length ?? 0;

    menu.appendChild(item('Duplicate page', () => {
      this.state.goToPage(pageIndex);
      this.state.duplicateCurrentPage();
    }));

    if (pageIndex > 0) {
      menu.appendChild(item('Move left', () => { this.state.goToPage(pageIndex); this.state.movePage(-1); }));
    }
    if (pageCount > 1 && pageIndex < pageCount - 1) {
      menu.appendChild(item('Move right', () => { this.state.goToPage(pageIndex); this.state.movePage(1); }));
    }

    menu.appendChild(item('Rename page…', () => {
      const design = this.state.get().design;
      if (!design?.pages) return;
      const current = design.pages[pageIndex]?.label ?? `Page ${pageIndex + 1}`;
      const name = prompt('Page name:', current);
      if (name !== null && name.trim()) {
        const pages = design.pages.map((p, i) => i === pageIndex ? { ...p, label: name.trim() } : p);
        this.state.set('design', { ...design, pages });
      }
    }));

    if (pageCount > 1) {
      menu.appendChild(item('Delete page', () => {
        this.state.goToPage(pageIndex);
        this.state.deleteCurrentPage();
      }));
    }

    document.body.appendChild(menu);

    const dismiss = (ev: MouseEvent) => {
      if (!menu.contains(ev.target as Node)) { menu.remove(); document.removeEventListener('click', dismiss, true); }
    };
    setTimeout(() => document.addEventListener('click', dismiss, true), 0);
  }

}

/** The selected page's thumbnail: outlined, label emphasised. */
function markActive(wrapper: HTMLElement, active: boolean): void {
  wrapper.style.outline = active ? '2px solid var(--color-primary)' : '';
  wrapper.style.outlineOffset = active ? '1px' : '';
  const label = wrapper.querySelector<HTMLElement>('[data-page-label]');
  if (label) {
    label.style.color = active ? 'var(--color-text)' : 'var(--color-text-muted)';
    label.style.fontWeight = active ? '600' : '';
  }
}
