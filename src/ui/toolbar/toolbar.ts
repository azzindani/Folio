import { type StateManager, type EditorState } from '../../editor/state';
import { registerServerHost } from '../../editor/server-host';
import type { EditorApp } from '../../editor/app';
import { playsAsScenes } from '../../editor/scene-deck';
import { EXPORT_SCALE_PRESETS, defaultScalePreset, getScalePreset } from '../../export/scale-presets';
import { showToast } from '../../utils/toast';
import { exportAsTemplate } from '../../schema/template';
import { composeTheme } from '../../styles/compose';
import { chromeIcon } from '../../editor/chrome-icons';
import { sc } from '../../utils/shortcut';

const FILE_ACTIONS = new Set(['new-design', 'open-file', 'save-file', 'add-page', 'catalog', 'library']);

/** One File-menu row: icon, label, shortcut. `data-action` routes it through onClick. */
function menuItem(action: string, icon: string, label: string, keys: string, cls = ''): string {
  return `<button class="fm-item${cls ? ` ${cls}` : ''}" type="button" role="menuitem" data-action="${action}">`
    + `${chromeIcon(icon, 14)}<span class="fm-l">${label}</span>${keys ? `<kbd class="fm-k">${keys}</kbd>` : ''}</button>`;
}

export class ToolbarManager {
  private container: HTMLElement;
  private state: StateManager;
  private app: EditorApp;

  constructor(container: HTMLElement, state: StateManager, app: EditorApp) {
    this.container = container;
    this.state = state;
    this.app = app;
    // Panels that ask the server to edit the design (a freeze, a cut to the beat) read its file and save from here.
    registerServerHost({ rel: () => app.serverDesignRel, save: () => app.saveToActiveTarget() });
    this.build();
    this.state.subscribe(this.onStateChange.bind(this));
    // Motion is invisible in the chrome until a design HAS some — a play button
    // that does nothing on most designs is worse than no button.
    this.app.motionPlayer?.subscribe(() => this.syncPlay());
    this.state.subscribe(() => this.syncPlay());
  }

  /**
   * ONE play button, because there is one thing a person means by "play": show
   * me the piece. Two buttons (Play / Play all) sitting side by side made the
   * reader choose between two words for the same verb, and a third ▶ in the
   * status bar made it three.
   *
   * What it plays follows the design, not the button: a deck (two pages or
   * more) plays every page as one piece on the scene stage; a single page plays
   * its own keyframes on the canvas. When neither exists there is nothing to
   * play, and the button is not there.
   */
  private syncPlay(): void {
    const btn = this.container.querySelector<HTMLButtonElement>('.toolbar-play');
    if (!btn) return;
    const deck = playsAsScenes(this.state.get().design);
    const player = this.app.motionPlayer;
    const playing = !deck && (player?.playing ?? false);
    btn.hidden = !deck && !(player?.hasMotion() ?? false);
    btn.dataset['scope'] = deck ? 'scenes' : 'motion';
    btn.innerHTML = playing
      ? '&#10073;&#10073;<span>Pause</span>'
      : '&#9654;<span>Play</span>';
    btn.title = deck
      ? 'Play every page as one piece, transitions included (Space)'
      : playing
        ? 'Pause (Space)'
        : `Play the ${Math.round(player?.duration ?? 0)}ms animation on the canvas (Space)`;
  }

  private build(): void {
    this.container.innerHTML = `
      <div class="toolbar-left">
        <div class="file-menu">
          <button class="toolbar-mark file-menu-btn" type="button" data-action="file-menu"
            aria-haspopup="menu" aria-expanded="false" title="Menu">
            <svg width="18" height="18" viewBox="0 0 18 18" fill="none" style="flex-shrink:0" aria-hidden="true">
              <rect width="18" height="18" rx="5" fill="var(--color-text)"/>
              <path d="M5 4h8.5v2.4H7.6v2.1h4.6v2.3H7.6V14H5V4z" fill="var(--color-surface)"/>
            </svg>
            <strong class="toolbar-brand">Folio</strong>
            <span class="file-menu-chev" aria-hidden="true">${chromeIcon('chevron', 12)}</span>
          </button>
          <div class="file-menu-pop" role="menu" hidden>
            ${menuItem('new-design', 'plus', 'New design', sc('⌘⌥N'))}
            ${menuItem('open-file', 'folder', 'Open file…', sc('⌘O'))}
            ${menuItem('save-file', 'download', 'Save', sc('⌘S'))}
            <div class="fm-sep" role="separator"></div>
            ${menuItem('add-page', 'page', 'Add page', '')}
            <div class="fm-sep" role="separator"></div>
            ${menuItem('catalog', 'grid', 'Catalog…', sc('⌘⇧C'))}
            ${menuItem('library', 'library', 'Design Library', '↗')}
          </div>
        </div>
        <span class="toolbar-slash" aria-hidden="true">/</span>
        <span class="toolbar-project-name">Untitled</span>
      </div>

      <div class="toolbar-center">
        <div class="mode-toggle">
          <button class="mode-btn active" data-mode="visual">Visual</button>
          <button class="mode-btn" data-mode="payload">Payload</button>
          <button class="mode-btn" data-mode="preview"
            title="Live interactive preview — runs the real exported report">Preview</button>
        </div>
      </div>

      <div class="toolbar-right">
        <button class="btn btn-sm toolbar-play" data-action="play" hidden
          title="Play (Space)">&#9654;<span>Play</span></button>
        <button class="btn btn-sm btn-icon" data-action="undo" title="Undo (Ctrl+Z)" aria-label="Undo">${chromeIcon('undo', 15)}</button>
        <button class="btn btn-sm btn-icon" data-action="redo" title="Redo (Ctrl+Shift+Z)" aria-label="Redo">${chromeIcon('redo', 15)}</button>
        <div class="export-group">
          <button class="btn btn-primary btn-sm" data-action="export" title="Export">Export</button>
          <div class="export-menu">
            <button class="export-item" data-format="svg">SVG (vector — unlimited resolution)</button>
            ${EXPORT_SCALE_PRESETS.map(p => `
              <button class="export-item" data-format="png" data-scale-preset="${p.id}" title="${p.description}">
                ${p.label}
              </button>`).join('')}
            <button class="export-item" data-format="pdf">PDF</button>
            <button class="export-item" data-format="html">HTML (self-contained)</button>
            <button class="export-item" data-format="html-report">Interactive Report (HTML)</button>
            <button class="export-item" data-format="mp4" title="Rendered on the server. A deck plays every page as one video, transitions included.">MP4 video</button>
            <button class="export-item" data-format="gif" title="Rendered on the server. A deck plays every page as one GIF, transitions included.">GIF animation</button>
            <div style="height:1px;background:var(--color-border);margin:2px 0"></div>
            <button class="export-item" data-format="batch">Batch Export…</button>
            <button class="export-item" data-format="template">Export as Template…</button>
          </div>
        </div>
      </div>
    `;

    this.container.addEventListener('click', this.onClick.bind(this));

    // Close the export and file menus on an outside click or Escape.
    document.addEventListener('click', (e) => {
      const t = e.target as HTMLElement;
      if (!t.closest('.export-group')) this.closeExportMenu();
      if (!t.closest('.file-menu')) this.toggleFileMenu(false);
    });
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape') this.toggleFileMenu(false); });
  }

  private onClick(e: MouseEvent): void {
    const target = e.target as HTMLElement;

    if (target.classList.contains('mode-btn')) {
      const mode = target.dataset.mode as 'visual' | 'payload' | 'preview';
      this.state.set('mode', mode, false);
      return;
    }

    const action = target.closest<HTMLElement>('[data-action]')?.dataset.action;
    if (action === 'play') { this.play(); return; }
    if (action === 'undo') { this.state.undo(); return; }
    if (action === 'redo') { this.state.redo(); return; }
    if (action === 'file-menu') { e.stopPropagation(); this.toggleFileMenu(); return; }
    if (action && FILE_ACTIONS.has(action)) this.toggleFileMenu(false);
    if (action === 'catalog') { this.app.openCatalog(); return; }
    if (action === 'new-design') { this.app.newDesignDialog(); return; }
    if (action === 'add-page') { this.state.addPage(); return; }
    if (action === 'open-file') { void this.app.fileTree?.triggerOpen(); return; }
    if (action === 'save-file') { this.app.fileTree?.triggerSave(); return; }
    if (action === 'library') { window.open('/library', '_blank', 'noopener'); return; }

    if (action === 'export') {
      e.stopPropagation();
      this.toggleExportMenu();
      return;
    }

    const format = target.dataset.format as 'svg' | 'png' | 'pdf' | 'html' | 'html-report' | 'mp4' | 'gif' | 'batch' | 'template' | undefined;
    if (format) {
      this.closeExportMenu();
      if (format === 'mp4' || format === 'gif') {
        const rel = this.app.serverDesignRel;
        const design = this.state.get().design;
        if (!rel || !design) { showToast('Video renders on the server: save this design to the library first.', 'info'); return; }
        const scenes = playsAsScenes(design);
        void import('../export/video-export-dialog').then(async ({ chooseVideoSettings, exportVideo }) => {
          const choice = await chooseVideoSettings(format, design, scenes);
          if (!choice) return;
          // The render reads the file on the server, so save first — or the video misses the last edits.
          await this.app.saveToActiveTarget();
          if (this.state.get().dirty) return;
          await exportVideo({ design: rel, type: format, scenes, ...choice });
        });
        return;
      }
      // A PDF renders on the server when the design lives in the library: it keeps going
      // if the tab closes or the phone sleeps, and the Exports tray hands the file over.
      if (format === 'pdf' && this.app.serverDesignRel) {
        const rel = this.app.serverDesignRel;
        void import('../export/video-export').then(async ({ exportVideo }) => {
          await this.app.saveToActiveTarget();
          if (this.state.get().dirty) return;
          await exportVideo({ design: rel, type: 'pdf', scenes: false });
        });
        return;
      }
      if (format === 'batch') {
        const { design, currentPageIndex } = this.state.get();
        // Export code loads on first export: it was ~30 KB of every editor start.
        if (design) void import('../dialogs/batch-export').then(({ batchExportDialog }) => batchExportDialog.open(design, currentPageIndex));
        return;
      }
      if (format === 'template') {
        this.triggerTemplateExport();
        return;
      }
      const scalePresetId = target.dataset.scalePreset;
      const scale = scalePresetId
        ? getScalePreset(scalePresetId)?.scale ?? defaultScalePreset().scale
        : defaultScalePreset().scale;
      this.triggerExport(format as 'svg' | 'png' | 'pdf' | 'html' | 'html-report', scale);
    }
  }

  /** Play the whole piece: the deck on the stage, a lone page on the canvas. */
  play(): void { this.app.playPiece(); }

  // Open/closed is a class, not an inline `display` — inline styles cannot be
  // overridden by a media query, and on a phone this menu has to stop being a
  // dropdown (it was clipped by the wrapped toolbar) and become a bottom sheet.
  private toggleExportMenu(): void {
    this.container.querySelector('.export-menu')?.classList.toggle('open');
  }

  /** The File menu under the Folio mark: everything that makes, opens or
   *  saves a design, which used to be four separate top-bar buttons. */
  private toggleFileMenu(open?: boolean): void {
    const pop = this.container.querySelector<HTMLElement>('.file-menu-pop');
    const btn = this.container.querySelector<HTMLElement>('.file-menu-btn');
    if (!pop || !btn) return;
    const next = open ?? pop.hidden;
    pop.hidden = !next;
    btn.setAttribute('aria-expanded', String(next));
  }

  private closeExportMenu(): void {
    this.container.querySelector('.export-menu')?.classList.remove('open');
  }

  private triggerTemplateExport(): void {
    const { design } = this.state.get();
    if (!design) { showToast('No design open', 'error'); return; }
    const template = exportAsTemplate(design);
    const json = JSON.stringify(template, null, 2);
    const blob = new Blob([json], { type: 'application/json' });
    const suggestedName = `${(design.meta.name ?? 'design').replace(/\s+/g, '-').toLowerCase()}.template.json`;

    if ('showSaveFilePicker' in window) {
      (window as Window & typeof globalThis & {
        showSaveFilePicker: (opts: unknown) => Promise<FileSystemFileHandle>
      }).showSaveFilePicker({
        suggestedName,
        types: [{ description: 'Template JSON', accept: { 'application/json': ['.json'] } }],
      }).then(async handle => {
        const writable = await handle.createWritable();
        await writable.write(blob);
        await writable.close();
        showToast(`Template saved (${template.slots.length} slots)`, 'success');
      }).catch((err: Error) => {
        if (err.name !== 'AbortError') {
          // Fallback
          const url = URL.createObjectURL(blob);
          const a = document.createElement('a');
          a.href = url; a.download = suggestedName; a.click();
          URL.revokeObjectURL(url);
          showToast(`Template exported (${template.slots.length} slots)`, 'success');
        }
      });
    } else {
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url; a.download = suggestedName; a.click();
      URL.revokeObjectURL(url);
      showToast(`Template exported (${template.slots.length} slots)`, 'success');
    }
  }

  private async triggerExport(
    format: 'svg' | 'png' | 'pdf' | 'html' | 'html-report',
    scale: number,
  ): Promise<void> {
    const { design, theme, palette, typePack, effectsPack } = this.state.get();
    if (!design) return;
    try {
      // Compose the picked style overlays into the theme EXACTLY as the canvas
      // does (composeTheme returns the base theme by reference when nothing is
      // picked) — otherwise the export renders the un-composed base theme and
      // its colours/type drift from the on-screen preview.
      const composed = theme
        ? composeTheme(theme, {
            palette: palette ?? undefined,
            typePack: typePack ?? undefined,
            effectsPack: effectsPack ?? undefined,
          })
        : undefined;
      // Capture the live canvas for raster formats so charts/tables/KPIs that
      // JS drew into foreignObjects are included (static re-render loses them).
      const liveElement = (format === 'png' || format === 'pdf')
        ? this.app.getCanvasExportNode() ?? undefined
        : undefined;
      const { exportDesign } = await import('../../export/exporter');
      await exportDesign(design, { format, theme: composed, scale, liveElement });
      const label = format === 'html-report' ? 'Interactive HTML' : format.toUpperCase();
      const suffix = format === 'png' ? ` (×${scale})` : '';
      showToast(`Exported as ${label}${suffix}`, 'success');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Export failed';
      showToast(msg, 'error');
    }
  }

  private onStateChange(state: EditorState, changedKeys: (keyof EditorState)[]): void {
    if (changedKeys.includes('mode')) {
      const btns = this.container.querySelectorAll('.mode-btn');
      btns.forEach(btn => {
        const el = btn as HTMLElement;
        el.classList.toggle('active', el.dataset.mode === state.mode);
      });
    }

    if (changedKeys.includes('design') && state.design) {
      const nameEl = this.container.querySelector('.toolbar-project-name');
      if (nameEl) nameEl.textContent = state.design.meta.name;
    }
  }
}
