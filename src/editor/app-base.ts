// Folio editor — EditorApp base: panel/manager fields + layout & UI-wiring methods.
// Split out of app.ts to stay within the line budget. EditorApp (app.ts) extends
// this with the constructor, init(), and design load/export/theme operations. Verbatim.
import { StateManager } from './state';
import { chromeIcon } from './chrome-icons';
import { playsAsScenes } from './scene-deck';
import { applyPinConstraints } from './pin-constraints';
import { CanvasManager } from './canvas';
import { PayloadEditor } from './payload-editor';
import type { LivePreview } from './live-preview';
import { afterShown } from './app-panels';
import { ToolbarManager } from '../ui/toolbar/toolbar';
import type { LayerPanelManager } from '../ui/panels/layer-panel';
import type { PropertiesPanelManager } from '../ui/panels/properties-panel';
import type { DataPanelManager } from '../ui/panels/data-panel';
import { wireLocalFolderPanel } from './local-folder-panel';
import { ViewWidth } from './panel-width';
import type { ScriptPanelManager } from '../ui/panels/script-panel';
import { isTouchLayout, isNarrowDesktop } from './breakpoints';
import type { ProblemsPanelManager } from '../ui/panels/problems-panel';
import { FileTreeManager } from '../ui/panels/file-tree';
import { PageStrip } from '../ui/panels/page-strip';
import type { IconBrowserManager } from '../ui/panels/icon-browser';
import type { FindReplaceManager } from '../ui/panels/find-replace';
import { PresentationMode } from '../ui/presentation/presentation-mode';
import { MinimapManager } from '../ui/panels/minimap';
import type { AccessibilityChecker } from '../ui/panels/accessibility-checker';
import { AlignToolbar } from '../ui/tools/align-toolbar';
import { ToolboxManager } from '../ui/tools/toolbox';
import type { CommandPalette } from '../ui/palette/command-palette';
import { KeyboardManager } from './keyboard';
import { PanelResizer } from '../ui/resize/panel-resizer';
import { hasVideoLayer } from './video-presence';
import { wireTimelineDock, type TimelineDock } from './timeline-dock';
import { TabBarManager } from '../ui/tabs/tab-bar';
import { ViewportLayoutManager } from '../ui/viewport/viewport-layout';
import { AutoSaveManager } from './auto-save';
import type { ColorPaletteManager } from '../ui/panels/color-palette';
import { canvasResizeDialog } from '../ui/dialogs/canvas-resize';
import type { ComponentLibraryManager } from '../ui/panels/component-library';
import type { AnimationPanel } from '../ui/panels/animation-panel';
import { ImageImportHandler } from './image-import-handler';
import type { TimelinePanelManager } from '../ui/panels/timeline-panel';
import { MotionPlayer } from './motion-player';
import type { SceneStage } from '../ui/scene-stage/scene-stage';
import type { ColorSchemePanelManager } from '../ui/panels/color-scheme-panel';
import type { AssetPanelManager } from '../ui/panels/asset-panel';
import { shellMarkup } from './app-shell';
import { driveScripts } from './canvas-script';

/** Find a layer by id at any depth — groups nest, and the selection is by id. */
function findLayerDeep<T extends { id: string; layers?: T[] }>(layers: T[], id: string): T | null {
  for (const l of layers) {
    if (l.id === id) return l;
    const hit = l.layers ? findLayerDeep(l.layers, id) : null;
    if (hit) return hit;
  }
  return null;
}

export abstract class EditorAppBase {
  protected container!: HTMLElement;
  state!: StateManager;
  canvas!: CanvasManager;
  payloadEditor!: PayloadEditor;
  livePreview?: LivePreview;
  protected toolbar!: ToolbarManager;
  protected toolbox!: ToolboxManager;
  protected alignToolbar!: AlignToolbar;
  fileTree!: FileTreeManager;
  protected layerPanel?: LayerPanelManager;
  protected propertiesPanel?: PropertiesPanelManager;
  protected dataPanel?: DataPanelManager;
  protected scriptPanel?: ScriptPanelManager;
  protected problemsPanel?: ProblemsPanelManager;
  protected iconBrowser?: IconBrowserManager;
  protected findReplace?: FindReplaceManager;
  presentation!: PresentationMode;
  protected minimap!: MinimapManager;
  protected a11y?: AccessibilityChecker;
  protected pageStrip!: PageStrip;
  protected commandPalette?: CommandPalette;
  protected keyboard!: KeyboardManager;
  protected activeFileHandle: FileSystemFileHandle | null = null;
  tabBar!: TabBarManager;
  viewportLayout!: ViewportLayoutManager;
  protected resizers: PanelResizer[] = [];
  protected autoSave!: AutoSaveManager;
  protected colorPalette?: ColorPaletteManager;
  protected componentLibrary?: ComponentLibraryManager;
  protected animationPanel?: AnimationPanel;
  protected imageImport!: ImageImportHandler;
  protected timelinePanel?: TimelinePanelManager;
  protected timelineDock: TimelineDock | null = null;
  /** Playback shared by the timeline panel and the canvas toolbar's play button.
   *  Assigned by the subclass constructor, NOT initialised here: a field
   *  initializer runs before the subclass builds `state`, so it would capture
   *  `undefined` and every hasMotion() call would throw. */
  motionPlayer!: MotionPlayer;
  private sceneStageInstance: SceneStage | null = null;
  private canvasSound: import('./canvas-sound').CanvasSound | null = null;
  private canvasSoundLoading = false;
  private canvasVideo: import('./canvas-video').CanvasVideo | null = null;
  private canvasVideoLoading = false;
  /**
   * Sound for a one-page piece on the canvas (canvas-sound.ts). Its chunk loads
   * once a design has sound, BEFORE the first Play — the audio context has to
   * start inside the click, and an import there would land after it.
   */
  protected wireCanvasSound(): void {
    const check = (): void => {
      if (this.canvasSound) { this.canvasSound.designChanged(); return; }
      const d = this.state.get().design;
      // A video layer's clip may carry sound, planned with the rest (video-sound.ts).
      const any = (d?.audio?.length ?? 0) > 0 || (d?.pages ?? []).some(p => (p.audio_cues?.length ?? 0) > 0) || hasVideoLayer(d);
      if (!any || this.canvasSoundLoading) return;
      this.canvasSoundLoading = true;
      void import('./canvas-sound')
        .then(m => { this.canvasSound ??= new m.CanvasSound(this.state, this.motionPlayer); })
        .catch(() => { this.canvasSoundLoading = false; });
    };
    this.state.subscribe((_s, keys) => { if (keys.includes('design') && !this.motionPlayer.posing) check(); });
    check();
  }
  /**
   * Footage on the canvas (canvas-video.ts): its chunk loads once a design has
   * a video layer; it keeps one <video> per layer across renders and drives it
   * from the player's clock.
   */
  /** Script components follow the transport (canvas-script.ts). */
  protected wireScripts(): void {
    let wired = false;
    const check = (): void => {
      const container = wired ? null : document.querySelector<HTMLElement>('.canvas-svg-container');
      if (container) { wired = true; driveScripts(this.motionPlayer, container); }
    };
    // The canvas is built after the layout: wire on the first design that reaches it.
    this.state.subscribe((_s, keys) => { if (keys.includes('design')) check(); });
    check();
  }
  protected wireCanvasVideo(): void {
    const check = (): void => {
      if (this.canvasVideo || this.canvasVideoLoading || !hasVideoLayer(this.state.get().design)) return;
      const container = document.querySelector<HTMLElement>('.canvas-svg-container');
      if (!container) return;
      this.canvasVideoLoading = true;
      void import('./canvas-video')
        .then(m => { this.canvasVideo ??= new m.CanvasVideo(this.state, this.motionPlayer, container); })
        .catch(() => { this.canvasVideoLoading = false; });
    };
    this.state.subscribe((_s, keys) => { if (keys.includes('design') && !this.motionPlayer.posing) check(); });
    check();
  }
  /** Play all: every page as one piece, transitions included. Loaded on first use —
   *  the scene compositor in the main bundle broke its 500KB budget — and built once;
   *  the per-page player stops as it opens, so no posed layer leaks into a frame. */
  async openSceneStage(opts: { play?: boolean; fromCurrentPage?: boolean } = {}): Promise<void> {
    if (!this.sceneStageInstance) {
      const [{ SceneStage }, { ScenePlayer }] = await Promise.all([import('../ui/scene-stage/scene-stage'), import('./scene-player')]);
      this.sceneStageInstance ??= new SceneStage(this.state, new ScenePlayer(this.state), () => this.motionPlayer.stop());
    }
    this.sceneStageInstance.open(opts);
  }
  /**
   * Play the piece — the one verb behind every play affordance in the editor.
   *
   * A deck (two pages or more) plays every page on the scene stage, transitions
   * and sound included; a single page plays its own keyframes on the canvas.
   * The toolbar button, Space and the command palette all land here, so none of
   * them can drift into meaning something slightly different.
   */
  playPiece(): void {
    if (playsAsScenes(this.state.get().design)) { void this.openSceneStage({ play: true }); return; }
    this.motionPlayer?.toggle();
  }
  protected colorSchemePanel?: ColorSchemePanelManager;
  protected assetPanel?: AssetPanelManager;
  /** Project of the open server-backed design, so the asset manager opens on
   *  the one you are working in rather than whichever the server lists first. */
  protected activeProject: string | null = null;

  protected buildLayout(): void {
    this.container.innerHTML = shellMarkup();
    this.wireActivityBar();
    this.wireRpanelTabs();
    this.wireThemeToggle();
    this.wireResizers();
    this.wireMobileNav();
    afterShown(() => this.watchServerExports()); // after a phone's first paint (app-panels.ts)
    this.wireModeChrome();
  }

  /**
   * Publish the view mode on the shell so CSS can dress the whole editor for it.
   *
   * Payload and Preview are FULL-SCREEN views, but the visual canvas used to
   * stay laid out underneath them — and its rulers (z-index 29/30) outrank the
   * Monaco container (z-index 10), so the YAML editor was read through a
   * tick-marked grid with the vertical ruler sitting on its line numbers. The
   * canvas keeps its geometry (visibility, not display: a hidden-then-shown
   * canvas measured 0×0 and came back at the wrong zoom) and stops painting.
   */
  protected wireModeChrome(): void {
    const apply = (mode: string): void => { this.container.dataset['mode'] = mode; };
    apply(this.state.get().mode);
    this.state.subscribe((s, keys) => { if (keys.includes('mode')) apply(s.mode); });
  }

  protected wireResizers(): void {
    const root = document.documentElement;

    // Left panel resize (right edge of left-panel)
    const leftHandle = this.container.querySelector<HTMLElement>('[data-resize="left"]');
    if (leftHandle) {
      const leftResizer = new PanelResizer({
        cssVar: '--left-panel-width',
        axis: 'x',
        // 600 was a layer list's ceiling. The asset manager is a file manager
        // and wants a tree plus four detail columns; the grid still clamps
        // against --canvas-floor, so the canvas cannot be crowded out.
        max: 720,
        min: 160,
        target: root,
      });
      const h = leftResizer.getHandle();
      leftHandle.replaceWith(h);
      this.resizers.push(leftResizer);
    }

    // Right panel resize (left edge of right-panel — dragging left grows the panel)
    const rightHandle = this.container.querySelector<HTMLElement>('[data-resize="right"]');
    if (rightHandle) {
      const rightResizer = new PanelResizer({
        cssVar: '--right-panel-width',
        axis: 'x',
        min: 200,
        max: 600,
        target: root,
        invert: true,
      });
      const h = rightResizer.getHandle();
      rightHandle.replaceWith(h);
      this.resizers.push(rightResizer);
    }

    // Formula bar height resize (drag bottom edge downward to expand)
    const formulaHandle = this.container.querySelector<HTMLElement>('[data-resize="formula"]');
    if (formulaHandle) {
      const formulaResizer = new PanelResizer({
        cssVar: '--formula-bar-height',
        axis: 'y',
        min: 0,
        max: 120,
        target: root,
      });
      const h = formulaResizer.getHandle();
      formulaHandle.replaceWith(h);
      this.resizers.push(formulaResizer);
    }

    // Page strip height resize (drag top edge upward to expand)
    const pageStripHandle = this.container.querySelector<HTMLElement>('[data-resize="page-strip"]');
    if (pageStripHandle) {
      const pageStripResizer = new PanelResizer({
        cssVar: '--page-strip-height',
        axis: 'y',
        min: 60,
        max: 360,
        target: root,
        invert: true,
      });
      const h = pageStripResizer.getHandle();
      pageStripHandle.replaceWith(h);
      this.resizers.push(pageStripResizer);
    }
  }

  protected wireActivityBar(): void {
    const actBtns = this.container.querySelectorAll<HTMLElement>('.act-btn[data-panel]');
    const panelViews = this.container.querySelectorAll<HTMLElement>('.left-panel-view');
    const leftPanel = this.container.querySelector<HTMLElement>('.left-panel')!;
    const app = leftPanel.closest('#app') as HTMLElement | null;

    let currentPanel = 'layers';

    const setCollapsed = (collapsed: boolean): void => {
      app?.classList.toggle('panel-collapsed', collapsed);
      actBtns.forEach(b => {
        const isCurrent = b.dataset.panel === currentPanel;
        // Drop the active highlight while collapsed so the bar reads as "closed"
        // (no panel open) rather than "this panel is selected but blank/broken".
        b.classList.toggle('active', !collapsed && isCurrent);
        b.setAttribute('aria-expanded', String(!collapsed && isCurrent));
      });
    };

    // On a touchscreen below desktop width the left panel is a slide-in
    // overlay (z-120) — starting expanded means it covers the canvas on load
    // and the design looks missing. Start collapsed there; the activity bar
    // re-opens it. A narrow MOUSE window keeps its docked panel.
    if (isTouchLayout() || isNarrowDesktop()) setCollapsed(true);

    const viewWidth = new ViewWidth();

    actBtns.forEach(btn => {
      btn.addEventListener('click', () => {
        const panelId = btn.dataset.panel!;
        const isCollapsed = !!app?.classList.contains('panel-collapsed');

        if (panelId === currentPanel) {
          setCollapsed(!isCollapsed);
          return;
        }

        currentPanel = panelId;
        actBtns.forEach(b => b.classList.toggle('active', b.dataset.panel === panelId));
        panelViews.forEach(v => v.classList.toggle('active', v.dataset.panel === panelId));
        setCollapsed(false);
        // The asset manager needs a file manager's width, not a layer list's.
        // Without this it opened at 260px with its tree folded away and its
        // verbs scrolled off the edge — indistinguishable from the old panel.
        viewWidth.apply(panelId);

        // The asset manager is lazy AND was only ever constructed as a side
        // effect of opening a server-backed design, so anyone who came here to
        // upload something first met an empty pane with no controls. Opening
        // the view is the moment it should exist; it finds its own project.
        if (panelId === 'project-assets') {
          // Null project is fine: the manager asks the server which projects
          // exist and picks one. Null token likewise — it reads the editor's
          // own token from the URL or the session.
          const ready = this.assetPanel
            ? Promise.resolve()
            : this.openAssetPanel(this.activeProject, null);
          // Clicking this button IS the request for a file manager, so give it
          // a window. Only from here — the panel is also constructed when a
          // design opens, and taking the screen then would bury the canvas.
          void ready.then(() => this.assetPanel?.openForBrowsing());
        }
      });
    });

    // Removed: floating .lpanel-expand-btn notch. The activity bar is
    // always visible and clicking any of its icons re-expands the panel.
  }

  protected wireRpanelTabs(): void {
    const tabs = this.container.querySelectorAll<HTMLElement>('.r-activity-bar .rpanel-tab');
    const panes = this.container.querySelectorAll<HTMLElement>('.rpanel-body .tab-pane');
    const app = this.container.closest('#app') ?? this.container;
    const panel = this.container.querySelector<HTMLElement>('.properties-panel');

    // Below desktop (≤1023px) the panel is an absolute/fixed slide-in overlay
    // shown via `.mob-open` — the grid `rpanel` column is forced to 0, so the
    // desktop-only `rpanel-collapsed` toggle does NOTHING there and used to leave
    // the panel stranded off-screen: the activity bar was visible and clickable
    // but the panel never appeared (looked permanently broken). The bar is still
    // shown on tablet, so its tabs must drive the same `.mob-open` the mobile-nav
    // uses. We deliberately do NOT raise `.mob-backdrop` here — on tablet its
    // z-index sits above the panel and would bury it; tablet closes by re-clicking
    // the active tab, mirroring the left panel (which has no backdrop either).
    const overlay = (): boolean => isTouchLayout();

    const showPane = (tabId: string): void => {
      tabs.forEach(t => t.classList.toggle('active', t.dataset.tab === tabId));
      panes.forEach(p => p.classList.toggle('active', p.dataset.tab === tabId));
    };

    tabs.forEach(tab => {
      tab.addEventListener('click', () => {
        const tabId = tab.dataset.tab!;
        const isActive = tab.classList.contains('active');

        if (overlay()) {
          const isOpen = !!panel?.classList.contains('mob-open');
          // Re-click the already-open tab → slide the overlay back out.
          if (isActive && isOpen) {
            panel?.classList.remove('mob-open');
            tabs.forEach(t => t.classList.remove('active'));
            return;
          }
          showPane(tabId);
          panel?.classList.add('mob-open');
          return;
        }

        // Desktop: collapse/expand via the grid column. Click already-active tab
        // while expanded → collapse, clearing the active highlight so the bar
        // reads as "closed" rather than "selected but blank".
        //
        // …EXCEPT when the tabs are folded into the panel header, where the tab
        // would collapse the very thing it lives in and disappear with it. A
        // control that deletes itself is a trapdoor, so there the strip's own
        // collapse button (and the edge handle) own that job.
        const isCollapsed = app.classList.contains('rpanel-collapsed');
        if (isActive && !isCollapsed && app.classList.contains('rtabs-folded')) return;
        if (isActive && !isCollapsed) {
          app.classList.add('rpanel-collapsed');
          tabs.forEach(t => t.classList.remove('active'));
          return;
        }
        showPane(tabId);
        app.classList.remove('rpanel-collapsed');
      });
    });
  }

  /**
   * Mount the live interactive preview over the canvas section. It sits on the
   * same stacking context as the canvas and shows itself only in 'preview'
   * mode, so the visual canvas keeps its own layout untouched.
   */
  protected mountLivePreview(): void {
    const section = this.container.querySelector<HTMLElement>('.canvas-section');
    if (!section || this.livePreview) return;
    const theme = document.documentElement.getAttribute('data-theme') ?? 'dark';
    // Lazy — the module drags in the whole report/interactive-render stack, and
    // Preview is an opt-in mode. Keeping it out of the main entry chunk is what
    // holds the bundle under its 500 KB budget. The constructor syncs to the
    // CURRENT mode, so switching to Preview before this resolves still works.
    void import('./live-preview')
      .then(({ LivePreview }) => {
        if (this.livePreview) return;
        this.livePreview = new LivePreview(this.state, section);
        this.livePreview.setTheme(theme);
      })
      .catch(() => {
        void import('../utils/toast').then(({ showToast }) => {
          showToast('Live preview unavailable — visual and payload modes still work', 'warning');
        });
      });
  }

  protected wireThemeToggle(): void {
    const btn = this.container.querySelector<HTMLElement>('#theme-toggle');
    if (!btn) return;
    const root = document.documentElement;

    // Restore persisted theme
    const saved = localStorage.getItem('folio:ui-theme') ?? 'dark';
    root.setAttribute('data-theme', saved);
    btn.innerHTML = saved === 'light' ? chromeIcon('moon') : chromeIcon('sun');
    btn.title = saved === 'light' ? 'Switch to dark theme' : 'Switch to light theme';

    btn.addEventListener('click', () => {
      const isLight = root.getAttribute('data-theme') === 'light';
      const next = isLight ? 'dark' : 'light';
      root.setAttribute('data-theme', next);
      btn.innerHTML = next === 'light' ? chromeIcon('moon') : chromeIcon('sun');
      btn.title = next === 'light' ? 'Switch to dark theme' : 'Switch to light theme';
      localStorage.setItem('folio:ui-theme', next);
      this.payloadEditor?.setTheme(next);
      this.livePreview?.setTheme(next);
    });
  }

  /** Pick up server renders started earlier — a reopened tab (or phone) finds its files waiting. Lazy: outside the entry budget. */
  protected watchServerExports(): void {
    void import('../ui/export/export-tray').then(({ startExportTray }) => startExportTray()).catch(() => undefined);
  }

  protected wireMobileNav(): void {
    // Bottom sheets, the nav and both popovers are touch-only chrome. A mouse
    // desktop never shows any of it, and the main entry chunk sits within a KB
    // of its 500KB budget — so it loads on a coarse pointer, like the gestures
    // and the selection HUD do.
    if (!(window.matchMedia?.('(pointer: coarse)').matches ?? false)) return;
    void import('./mobile-sheet').then(({ wireMobileSheets }) => wireMobileSheets(this.container, {
      // Sheets float OVER the canvas now — nothing to re-lay out. Re-fitting
      // here is what used to drop the design from 29% to 12% the moment you
      // opened Layers; the zoom you picked is yours to keep.
      openPalette: () => this.commandPalette?.open?.(),
      openAssets: () => { void this.showAssetLibrary(); },
      revealSelection: (visibleBottom) => this.revealSelectionAbove(visibleBottom),
    }));
  }

  /**
   * Pan (never zoom) so the selected layer sits above an open sheet.
   *
   * The complaint this answers: "if I open the layer structure I can't see which
   * component I selected". The selection's on-screen box is measured directly
   * from the rendered SVG, so this works at any zoom and for nested layers.
   */
  protected revealSelectionAbove(visibleBottom: number): void {
    const id = this.state?.get().selectedLayerIds[0];
    if (!id) return;
    const pane = this.container.querySelector<HTMLElement>('.viewport-pane.active') ?? this.container;
    const el = pane.querySelector<SVGGraphicsElement>(`svg [data-layer-id="${CSS.escape(id)}"]`);
    if (!el) return;
    const r = el.getBoundingClientRect();
    const paneTop = pane.getBoundingClientRect().top + 40;   // clear the ruler
    const margin = 16;
    const below = r.bottom - (visibleBottom - margin);
    if (below <= 0) return;
    // Never push the layer's top off the other edge — a partly visible layer
    // beats a perfectly framed one that has scrolled under the toolbar.
    const dy = Math.min(below, Math.max(0, r.top - paneTop));
    if (dy <= 0) return;
    this.state.set('panY', (this.state.get().panY ?? 0) - dy);
  }

  /** Load the asset library on first use.
   *
   *  It is a whole file manager — grid, folders, upload, rename — and it only
   *  matters once a server-backed design is open. Importing it eagerly put all
   *  of that in the main entry chunk, which pushed the bundle past its 500KB
   *  budget; this defers it to the moment a project actually exists. */
  protected async openAssetPanel(project: string | null, token: string | null): Promise<void> {
    const host = this.container.querySelector<HTMLElement>('.project-assets-content');
    if (!host) return;
    if (project) this.activeProject = project;
    if (!this.assetPanel) {
      const { AssetPanelManager } = await import('../ui/panels/asset-panel');
      this.assetPanel = new AssetPanelManager(host, this.state, { docked: true });
      // The constructor already boots with no project; only tell it about a
      // specific one when we actually have it, or a design opening right after
      // would make it list twice.
      if (!project) return;
    }
    this.assetPanel.setProject(project, token);
  }

  /** Open the asset library view.
   *
   *  The activity bar is hidden below 768px, so on a phone this is the ONLY way
   *  in — the file manager shipped with its door bricked up. Reuses the hidden
   *  activity button's own handler rather than duplicating the view switch. */
  protected async showAssetLibrary(): Promise<void> {
    if (!this.assetPanel) await this.openAssetPanel(null, null);
    this.container.querySelector<HTMLElement>('.act-btn[data-panel="project-assets"]')?.click();
  }

  /** The Files panel's LOCAL folder picker — a directory on this machine, not
   *  the project's server-side asset store. Lives in its own module. */
  protected wireAssetPanel(): void {
    wireLocalFolderPanel(this.container, this.imageImport);
  }

  /** Show, hide or (no argument) flip the timeline dock; false on a phone, where the timeline is a sheet. */
  toggleTimeline(open?: boolean): boolean { return this.timelineDock?.toggle(open) ?? false; }

  protected wireStatusBar(): void {
    this.timelineDock = wireTimelineDock(this.container, this.state);
    const q = <T extends HTMLElement>(sel: string) =>
      this.container.querySelector<T>(sel);

    // Zoom controls
    q('#zoom-out')?.addEventListener('click', () => {
      const z = Math.max(0.1, (this.state.get().zoom ?? 1) - 0.1);
      this.state.set('zoom', parseFloat(z.toFixed(2)));
    });
    q('#zoom-in')?.addEventListener('click', () => {
      const z = Math.min(4, (this.state.get().zoom ?? 1) + 0.1);
      this.state.set('zoom', parseFloat(z.toFixed(2)));
    });
    q('#zoom-fit')?.addEventListener('click', () => {
      this.canvas?.fitToScreen?.();
    });

    // Grid / snap toggles
    q('#toggle-grid')?.addEventListener('click', () => {
      const v = !this.state.get().gridVisible;
      this.state.set('gridVisible', v);
      q('#toggle-grid')?.classList.toggle('active', v);
    });
    q('#toggle-snap')?.addEventListener('click', () => {
      const v = !this.state.get().snapEnabled;
      this.state.set('snapEnabled', v);
      q('#toggle-snap')?.classList.toggle('active', v);
    });

    // Canvas resize dialog
    q('#canvas-resize')?.addEventListener('click', () => this.openResizeDialog());

    // Presentation mode (F5)
    q('#status-preview')?.addEventListener('click', () => this.presentation.open());

    // Ruler unit toggle (click cycles px → mm → cm → in → px)
    const rulerUnitBtn = q<HTMLSpanElement>('#sb-ruler-unit');
    if (rulerUnitBtn) {
      import('../utils/ruler-units').then(({ nextRulerUnit }) => {
        rulerUnitBtn.addEventListener('click', () => {
          const next = nextRulerUnit(this.state.get().rulerUnit);
          this.state.set('rulerUnit', next, false);
        });
      });
    }

    // Sync zoom display + ruler unit badge
    this.state.subscribe((state, keys) => {
      if (keys.includes('zoom')) {
        const val = q<HTMLSpanElement>('.sb-zoom-val');
        if (val) val.textContent = `${Math.round((state.zoom ?? 1) * 100)}%`;
      }
      if (keys.includes('rulerUnit')) {
        const unitBtn = q<HTMLSpanElement>('#sb-ruler-unit');
        if (unitBtn) unitBtn.textContent = state.rulerUnit;
      }
      if (keys.includes('selectedLayerIds') || keys.includes('design')) {
        this.updateFormulaBar();
        const info = q<HTMLSpanElement>('#sb-info');
        if (info) {
          const n = state.selectedLayerIds?.length ?? 0;
          info.textContent = n > 0 ? `${n} layer${n > 1 ? 's' : ''} selected` : '';
        }
      }
    });
    // Once at startup: nothing is selected yet, and the phone's collapsed
    // formula bar is a class that has to be on the shell before first paint.
    this.updateFormulaBar();
  }

  protected updateFormulaBar(): void {
    const state = this.state.get();
    const layerId = state.selectedLayerIds?.[0];
    const idEl = this.container.querySelector<HTMLElement>('.fb-layer-id');
    const inputEl = this.container.querySelector<HTMLInputElement>('.fb-input');
    if (!idEl || !inputEl) return;

    // The phone collapses the bar when there is nothing in it: 44px of "Select
    // a layer to inspect…" above a 390px canvas is a caption, not a control.
    this.container.classList.toggle('no-selection', !layerId);

    if (!layerId) {
      idEl.textContent = '—';
      inputEl.value = '';
      inputEl.placeholder = 'Select a layer to inspect…';
      return;
    }

    // NESTED, not top-level. Every MCP design is one group with the real layers
    // inside it, so a flat .find() matched nothing and the bar sat on "—" with a
    // layer plainly selected — it looked broken because it was.
    const layer = findLayerDeep(this.state.getCurrentLayers() as { id: string }[], layerId);
    if (!layer) return;

    idEl.textContent = layer.id;
    // Show primary property for layer type
    const l = layer as unknown as Record<string, unknown> & { type?: string; content?: { value?: string }; fill?: { color?: string }; src?: string };
    const primary =
      l.type === 'text'  ? (l.content as { value?: string })?.value ?? '' :
      l.type === 'image' ? String(l.src ?? '') :
      l.type === 'rect' || l.type === 'circle' ? String((l.fill as { color?: string })?.color ?? '') :
      '';
    inputEl.value = primary;
    inputEl.placeholder = `${l.type ?? 'layer'} — edit value`;
  }

  /** Open the canvas-resize / aspect-ratio dialog for the current design.
   *  Shared by the status-bar button and the command palette. */
  openResizeDialog(): void {
    const doc = this.state.get().design?.document;
    if (!doc) return;
    canvasResizeDialog.open(
      { width: doc.width, height: doc.height, dpi: doc.dpi ?? 96, unit: (doc.unit ?? 'px') as import('../ui/dialogs/canvas-resize').CanvasDocSpec['unit'] },
      (spec) => {
        const design = this.state.get().design;
        if (!design) return;
        const from = { width: doc.width, height: doc.height };
        const to = { width: spec.width, height: spec.height };
        const layers = applyPinConstraints(design.layers ?? [], from, to);
        this.state.set('design', { ...design, layers, document: { ...design.document, ...spec } });
      },
    );
  }

}
