import { takeEarlyDesign, dropInstantPreview } from './early-design';
import { deferPanel, buildDeferredPanels, buildDeferredAfterFirstDesign, afterShown, holdUntilShown } from './app-panels';
import { subscribeMCPEvents, parseMCPParams } from './mcp-events';
import { StateManager } from './state';
import { MotionPlayer } from './motion-player';
import { CanvasManager } from './canvas';
import { PayloadEditor } from './payload-editor';
import { ToolbarManager } from '../ui/toolbar/toolbar';
import { FileTreeManager } from '../ui/panels/file-tree';
import { PageStrip } from '../ui/panels/page-strip';
import { PresentationMode } from '../ui/presentation/presentation-mode';
import { MinimapManager } from '../ui/panels/minimap';
import { openPrintWindow } from '../export/print-mode';
import { AlignToolbar } from '../ui/tools/align-toolbar';
import { ToolboxManager } from '../ui/tools/toolbox';
import { KeyboardManager } from './keyboard';
import { loadParser } from '../schema/parser-lazy';
import { withAnimationMirror } from '../animation/page-animations';
import { validateDesignSpec } from '../schema/validator';
import type { DesignSpec, ThemeSpec } from '../schema/types';
import { ensureDesignFonts, designFontFamilies } from '../styles/font-loader';
import { fileWatcher } from '../fs/file-watcher';
import { BUILTIN_THEMES } from '../themes/builtin';
import { TabBarManager } from '../ui/tabs/tab-bar';
import { ViewportLayoutManager } from '../ui/viewport/viewport-layout';
import { AutoSaveManager } from './auto-save';
import { ImageImportHandler } from './image-import-handler';
import { resolveStyleRefs } from './style-refs';
import { EditorAppBase } from './app-base';
import { wireMobileToolbarOverflow } from './mobile-toolbar';
import { SAMPLE_DESIGN } from './sample-design';
import { pageToShow } from './page-index';
import { makeBlankDesign } from './blank-design';
import { canvasResizeDialog, type CanvasDocSpec } from '../ui/dialogs/canvas-resize';
import { wireContextMenuLazily } from './context-menu-lazy';
import { wireRightPanelTabs } from './rpanel-tabs';
import { wireProjectAssets, type ProjectAssetHost } from './project-assets';

export class EditorApp extends EditorAppBase {
  /** Path (relative to the projects dir) of the design when it was opened from
   *  the library / MCP — the target for server-backed auto-save. Null until a
   *  design is opened from or first saved into the library. */
  serverDesignRel: string | null = null;

  constructor(container: HTMLElement) {
    super();
    this.container = container;
    this.state = new StateManager();
    this.motionPlayer = new MotionPlayer(this.state);
    this.wireCanvasSound();
    this.wireCanvasVideo();
  }
  async init(): Promise<void> {
    // A phone opening a design: edit-time modules wait for its first paint (app-panels.ts).
    if (window.matchMedia?.('(max-width: 767px)').matches) holdUntilShown(this.state);
    this.buildLayout();
    this.wireScripts();
    this.initAutoSave();

    // Tab bar (Sprint 2 — file tabs)
    const tabBarContainer = this.container.querySelector<HTMLElement>('.tab-bar-container')!;
    this.tabBar = new TabBarManager(
      tabBarContainer,
      this.state,
      (tab) => { void this.loadFromYAML(tab.yamlSource); },
      (_tabId) => { /* handle close — open blank if last tab */ },
    );

    // Viewport layout (Sprint 2 — split panes)
    const viewportArea = this.container.querySelector<HTMLElement>('.viewport-area')!;
    this.viewportLayout = new ViewportLayoutManager(viewportArea);

    // Primary canvas mounts into the active pane
    const primaryPane = this.viewportLayout.getActivePaneEl()
      ?? this.container.querySelector('.canvas-section')!;

    this.canvas = new CanvasManager(primaryPane, this.state);
    // Pinch/pan/long-press/double-tap. The canvas's own input path is mouse and
    // wheel only, which on a phone left no way to move the view at all. Loaded
    // only where there is a touchscreen — it is dead weight in the desktop
    // bundle, which sits within a KB of its budget.
    if (window.matchMedia?.('(pointer: coarse)').matches) {
      void import('./touch-gestures').then(m => m.wireTouchGestures(primaryPane, this.state));
      // Options belong beside the object they act on. A touch device has no
      // hover and no right-click, so selecting a layer brings the verbs to it
      // instead of sending the thumb to the bottom of the screen and back.
      afterShown(() => { void import('./selection-hud').then(m => m.wireSelectionHud(this.container, this.state)); });
    }

    // Refit the canvas when the viewport changes so design content stays
    // visible after window resize or device-orientation change. Debounced
    // to coalesce rapid resize events.
    let resizeTimer: ReturnType<typeof setTimeout> | null = null;
    window.addEventListener('resize', () => {
      if (resizeTimer) clearTimeout(resizeTimer);
      resizeTimer = setTimeout(() => this.canvas?.fitToScreen?.(), 150);
    });

    this.toolbar = new ToolbarManager(
      this.container.querySelector('.toolbar')!,
      this.state,
      this,
    );
    // After the toolbar exists — both MOVE its controls, so they have nothing to
    // collect while buildLayout's .toolbar is still empty. Disjoint media
    // queries (tablet / phone), so only one ever holds a given node. The dock
    // is phone-only and loads on a coarse pointer: in the desktop bundle, which
    // sits within a KB of its 500KB budget, it is dead weight.
    wireMobileToolbarOverflow(this.container);
    if (window.matchMedia?.('(pointer: coarse)').matches) {
      void import('./mobile-dock').then(m => m.wireMobileDock(this.container));
    }
    // After bindRightPanelTabs (in buildLayout's wiring) — the rail's node is
    // MOVED here, and every binding on it has to already exist.
    wireRightPanelTabs(this.container);

    this.toolbox = new ToolboxManager(
      this.container.querySelector('.tools-panel')!,
      this.state,
    );

    this.alignToolbar = new AlignToolbar(primaryPane, this.state);
    // The context menu is a full command surface now, so it earns its own
    // chunk: nothing about it is needed until the first right-click (or the
    // long-press that synthesises one). The pane keeps a one-shot listener
    // that loads the module and re-dispatches the event it swallowed.
    wireContextMenuLazily(primaryPane as HTMLElement, this.state);

    this.fileTree = new FileTreeManager(
      this.container.querySelector('.file-tree-content')!,
      this.state,
      {
        onOpen: (yaml, name, handle) => {
          void this.loadFromYAML(yaml).then(() => {
            if (handle) this.setActiveFileHandle(handle as FileSystemFileHandle, yaml);
            this.state.get().design && (this.state.get().design!.meta.name = name.replace(/\..*$/, ''));
          }).catch(() => { /* not a design — the file tree reports it */ });
        },
        onSave: () => this.getYAML(),
        onServerSave: () => this.saveToActiveTarget(),
      },
    );

    // Panels off the first view: built when shown, or once the design is up (app-panels.ts).
    const at = (sel: string): HTMLElement | null => this.container.querySelector<HTMLElement>(sel);
    const st = this.state;
    const lay = at('.layer-panel'), props = at('.properties-content'), data = at('.data-content'), scr = at('.scripts-content');
    const prob = at('.problems-content'), icons = at('.icon-browser-content'), find = at('.find-replace-content'), ally = at('.a11y-content');
    if (lay) deferPanel(lay, st, m => { this.layerPanel = new m.LayerPanelManager(lay, st); });
    if (props) deferPanel(props, st, m => { this.propertiesPanel = new m.PropertiesPanelManager(props, st); });
    if (data) deferPanel(data, st, m => { this.dataPanel = new m.DataPanelManager(data, st); });
    if (scr) deferPanel(scr, st, m => { this.scriptPanel = new m.ScriptPanelManager(scr, st); });
    if (prob) deferPanel(prob, st, m => { this.problemsPanel = new m.ProblemsPanelManager(prob, st); });
    if (icons) deferPanel(icons, st, m => { this.iconBrowser = new m.IconBrowserManager(icons, st); });
    if (find) deferPanel(find, st, m => { this.findReplace = new m.FindReplaceManager(find, st); });
    if (ally) deferPanel(ally, st, m => { this.a11y = new m.AccessibilityChecker(ally, st); });

    this.presentation = new PresentationMode(this.state);

    this.minimap = new MinimapManager(
      this.container.querySelector('.minimap-container')!,
      this.state,
    );

    // Color palette — wires pick callback to active color property
    const pal = at('.color-palette-content');
    if (pal) deferPanel(pal, st, m => {
      this.colorPalette = new m.ColorPaletteManager(pal, st, (hex) => {
        // Apply to first selected layer's fill color (best-effort)
        const sel = this.state.getSelectedLayers();
        if (sel.length > 0) {
          const l = sel[0] as unknown as { id: string; fill?: Record<string, unknown> };
          if (l.fill && typeof l.fill === 'object') {
            this.state.updateLayer(l.id, { fill: { ...l.fill, color: hex } } as Parameters<typeof this.state.updateLayer>[1]);
          }
        }
      });
      this.imageImport.setPalette(this.colorPalette);
    });

    // Image import: paste / drag-drop SVG + PNG onto the canvas
    this.imageImport = new ImageImportHandler(this.state);
    this.imageImport.wire(this.container);
    this.wireAssetPanel();

    // Animation panel
    const anim = at('.animate-content');
    if (anim) deferPanel(anim, st, m => { this.animationPanel = new m.AnimationPanel(anim, st); });

    // Timeline panel
    const timelineContainer = this.container.querySelector<HTMLElement>('.timeline-content');
    if (timelineContainer) {
      // Loaded on its own chunk: the ruler, its editing and the easing picker are
      // a tab away, and the main bundle sits at its budget.
      afterShown(() => void import('../ui/panels/timeline-panel').then(({ TimelinePanelManager }) => {
        this.timelinePanel = this.state.catchUp(() => new TimelinePanelManager(timelineContainer, this.state, this.motionPlayer));
        this.timelinePanel.onTrailsToggle = (on: boolean) => this.canvas.setMotionTrails(on);
      }).catch(() => { timelineContainer.textContent = 'The timeline could not load — reload the editor.'; }));
      // The trail is measured from the design as AUTHORED, never from whatever
      // pose is on screen — so it stays put while the scene plays, and can be
      // switched on mid-playback.
      this.canvas.setAuthoredLayerSource(() => this.motionPlayer.authoredLayers());
      this.canvas.setPosedSource(() => this.motionPlayer.isPosed);
      // Gallery cells are posed beside the design: the canvas draws them, and redraws when only they moved.
      this.canvas.setGeneratedPoseSource(() => this.motionPlayer.generatedPoses());
      this.motionPlayer.setRedraw(() => this.canvas.render());
    }

    // Color scheme panel (inside colors tab)
    const scheme = at('.color-scheme-content');
    if (scheme) deferPanel(scheme, st, m => { this.colorSchemePanel = new m.ColorSchemePanelManager(scheme, hex => { this.colorPalette?.['onPick'](hex); }); });

    // Component library panel
    const comp = at('.comp-library-content');
    if (comp) deferPanel(comp, st, m => { this.componentLibrary = new m.ComponentLibraryManager(comp, st); });

    // Page strip lives in its own resizable section below the canvas
    this.pageStrip = new PageStrip(
      this.container.querySelector('.page-strip-content')!,
      this.state,
    );
    // Show/hide page strip section based on whether design has pages
    this.state.subscribe((state, keys) => {
      if (!keys.includes('design')) return;
      const section = this.container.querySelector<HTMLElement>('#page-strip-section');
      if (!section) return;
      const hasPages = (state.design?.pages?.length ?? 0) > 0;
      section.style.display = hasPages ? '' : 'none';
    });

    this.wireStatusBar();
    afterShown(() => this.mountLivePreview());
    this.keyboard = new KeyboardManager(this.state, this);

    // Command palette — no container to watch: built with the other deferred panels.
    deferPanel(null, this.state, m => { this.commandPalette = new m.CommandPalette(this.container, this.state, this); });

    // Payload editor shell — Monaco is fetched only when Payload mode opens
    // viewportArea is cleared by ViewportLayoutManager, so create the container programmatically
    const monacoContainer = document.createElement('div');
    monacoContainer.className = 'monaco-container';
    monacoContainer.style.display = 'none';
    viewportArea.appendChild(monacoContainer);
    // Monaco itself loads on the first visit to Payload mode (PayloadEditor.ensureLoaded).
    this.payloadEditor = new PayloadEditor(monacoContainer, this.state);

    // Load default theme + sample design
    this.state.set('theme', BUILTIN_THEMES['dark-tech']);
    // Opening a file: draw nothing until it arrives. Rendering the sample first
    // (canvas, every thumbnail, then throwing it all away) was a phone's
    // slowest half-second of the open.
    if (!opensFile()) this.loadDesign(SAMPLE_DESIGN);

    // File watcher: reload design when YAML is modified externally
    fileWatcher.onChange((_name, content) => {
      // Invalid YAML from an external editor: ignore until it is valid.
      this.loadFromYAML(content).catch(() => undefined);
    });

    // MCP live-refresh: when the user opens the editor with `?mcp_url=...`
    // (typically minted by the MCP `open_in_editor` tool), subscribe to
    // /editor/events on the MCP HTTP server and reload the design as soon
    // as a tool call mutates the underlying YAML.
    this.subscribeMCPLiveRefresh();
    // A phone shows none of the deferred panels at open: build them once the design is up.
    // Elsewhere they are on screen, so they exist by the time init resolves (folio:ready).
    if (window.matchMedia?.('(max-width: 767px)').matches) buildDeferredAfterFirstDesign(this.state);
    else await buildDeferredPanels();
  }

  private subscribeMCPLiveRefresh(): void {
    if (typeof location === 'undefined' || typeof EventSource === 'undefined') return;
    {
      const params = parseMCPParams(); // statically imported: a lazy chunk here put a round trip before the design load

      // Jupyter-style ?token=: stash for fetches and SSE. Stick in
      // sessionStorage so reload-without-token-in-URL still authenticates.
      const urlToken = new URLSearchParams(location.search).get('token');
      if (urlToken) {
        try { sessionStorage.setItem('folio_editor_token', urlToken); } catch { /* private mode */ }
      }

      // Initial load: open_in_editor produces URLs with ?file=/abs/path
      // pointing at a design YAML on disk. Fetch via /__project_files/*.
      if (params.designPath) void this.loadFromQueryParam(params.designPath, params.page);

      if (!params.mcpUrl) return;
      try {
        subscribeMCPEvents({
          mcpUrl: params.mcpUrl,
          designPath: params.designPath,
          // EventSource doesn't support headers — pass the token in the URL.
          token: this.readEditorToken(),
          onFileChanged: (yamlContent) => {
            // An MCP edit reloads the design; the page being watched stays on screen.
            const at = this.state.get().currentPageIndex;
            this.loadFromYAML(yamlContent).then(() => this.showPage(at)).catch(() => { /* invalid YAML — wait for next event */ });
            void import('../utils/toast').then(({ showToast }) => showToast('Design updated by MCP', 'info'));
          },
          onError: () => { /* connection blip — EventSource auto-reconnects */ },
        });
      } catch { /* MCP server unreachable — silent fallback */ }
    }
  }

  private readEditorToken(): string | undefined {
    try {
      const fromUrl = new URLSearchParams(location.search).get('token');
      if (fromUrl) return fromUrl;
      const fromStore = sessionStorage.getItem('folio_editor_token');
      return fromStore ?? undefined;
    } catch { return undefined; }
  }

  /** Show page `index` (0-based) when the design has it. The MCP's open_url
   *  carries ?page=N; the editor used to open every link on the first page. */
  private showPage(index: number | undefined): void {
    const at = pageToShow(index, this.state.get().design?.pages?.length ?? 0);
    if (at !== undefined) this.state.set('currentPageIndex', at);
  }

  private async loadFromQueryParam(absDesignPath: string, page?: number): Promise<void> {
    // Map container-side absolute path → relative URL under /files/. The
    // host's bind-mount makes /home/folio/projects/<x> visible at /files/<x>.
    const PROJECTS_PREFIX = '/home/folio/projects/';
    let rel: string;
    if (absDesignPath.startsWith(PROJECTS_PREFIX)) {
      rel = absDesignPath.slice(PROJECTS_PREFIX.length);
    } else {
      // Local dev: project paths may live anywhere on disk. Fall back to
      // the basename — the user can still use Files panel to open it.
      // eslint-disable-next-line no-console
      console.warn('[editor] ?file= path is outside FOLIO_PROJECTS_DIR; cannot auto-load:', absDesignPath);
      return;
    }
    // /__project_files/* is served by the editor's own static-server and
    // shares its auth scope (no separate Caddy basic_auth realm to confuse
    // the browser). Avoids fetch-vs-cached-basic-auth quirks.
    const url = `/__project_files/${rel.split('/').map(encodeURIComponent).join('/')}`;
    const token = this.readEditorToken();
    try {
      const r = await (takeEarlyDesign(url) ?? fetch(`${url}?as=json`, {
        credentials: 'include',
        cache: 'no-store',
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      }));
      if (!r.ok) {
        // eslint-disable-next-line no-console
        console.warn(`[editor] could not fetch ?file= target: ${r.status} ${url}`);
        return;
      }
      // JSON when the server pre-parsed it (?as=json): no YAML parser on the open.
      const parsed = (r.headers.get('content-type') ?? '').includes('json');
      const body = parsed ? (await r.json() as DesignSpec) : await r.text();
      // Install the asset-URL resolver BEFORE the first render — the canvas
      // caches per-layer SVG, so a resolver installed after loadFromYAML
      // would leave relative image srcs broken until the layer changes.
      this.wireProjectAssets(rel);
      if (typeof body === 'string') await this.loadFromYAML(body); else this.loadDesign(body);
      this.showPage(page);
      // Route auto-save (and Ctrl+S) back to this server file so edits persist
      // in the library — no browser file handle needed.
      this.serverDesignRel = rel;
      this.autoSave.setServerSink((y) => this.putDesignToServer(rel, y));
      void import('../utils/toast').then(({ showToast }) => showToast(`Loaded ${rel.split('/').pop() ?? rel}`, 'success'));
    } catch (err) {
      // eslint-disable-next-line no-console
      console.warn('[editor] ?file= load failed:', err);
      // Surface it — otherwise the canvas silently keeps the sample design and
      // the user thinks their file produced someone else's poster.
      dropInstantPreview();
      const msg = err instanceof Error ? err.message : String(err);
      void import('../utils/toast').then(({ showToast }) =>
        showToast(`Could not open ${rel.split('/').pop() ?? rel}: ${msg}`, 'error'));
    }
  }

  /** Server-backed design: the project's assets, fonts and image drops.
   *  The work lives in project-assets.ts; this hands it what it borrows. */
  private wireProjectAssets(designRel: string): void {
    wireProjectAssets(this.assetHost(), designRel);
  }

  private assetHost(): ProjectAssetHost {
    return {
      readToken: () => this.readEditorToken(),
      imageImport: this.imageImport,
      openAssetPanel: (project, token) => { afterShown(() => void this.openAssetPanel(project, token)); },
    };
  }

  setActiveFileHandle(handle: FileSystemFileHandle, content: string): void {
    if (this.activeFileHandle) {
      fileWatcher.unwatch(this.activeFileHandle.name);
    }
    this.activeFileHandle = handle;
    fileWatcher.watch(handle, content);
    this.autoSave.setFileHandle(handle);
  }

  private initAutoSave(): void {
    this.autoSave = new AutoSaveManager(30_000, async () => {
      if (!this.state.get().dirty) return null;
      return this.getYAML();
    });

    this.autoSave.onSavedCallback(() => {
      this.state.set('dirty', false, false);
      if (this.activeFileHandle) {
        this.tabBar?.markDirty(this.activeFileHandle.name, false);
      }
    });

    this.autoSave.onErrorCallback(() => {
      import('../utils/toast').then(({ showToast }) => {
        showToast('Auto-save failed — check file permissions', 'error');
      });
    });

    // Mark dirty on design changes
    this.state.subscribe((_, keys) => {
      if (keys.includes('design')) {
        this.autoSave.markDirty();
        if (this.activeFileHandle) {
          this.tabBar?.markDirty(this.activeFileHandle.name, true);
        }
      }
    });

    this.autoSave.start();
  }

  loadDesign(spec: DesignSpec): void {
    // A console note only (the Problems panel shows them): after the open, not inside it.
    setTimeout(() => {
      const critical = validateDesignSpec(spec).filter(e => e.severity === 'error');
      // eslint-disable-next-line no-console
      if (critical.length > 0) console.warn('Design validation warnings:', critical);
    }, 1000);

    // Resolve the spec's theme.ref against the builtin registry. Without
    // this, state.theme stays at whatever the previous design used, so a
    // YAML declaring `theme: { ref: editorial-cream }` renders against the
    // prior dark theme (background dark, $text dark → invisible).
    const themeAny = spec.theme as { ref?: string; colors?: unknown } | undefined;
    const themeRef = themeAny && 'ref' in themeAny ? themeAny.ref : undefined;
    const resolvedTheme = themeRef && BUILTIN_THEMES[themeRef]
      ? BUILTIN_THEMES[themeRef]
      : (themeAny && 'colors' in themeAny ? (themeAny as ThemeSpec) : undefined);

    // A pose of the old design must not be written back onto this one.
    this.motionPlayer?.forget();
    this.state.batch(() => {
      this.state.set('design', spec);
      // No YAML dump here: it cost ~300 ms of a phone's open, and its one reader,
      // the Payload editor, serializes the design itself when it opens.
      this.state.set('selectedLayerIds', []);
      this.state.set('currentPageIndex', 0);
      this.state.set('dirty', false);
      if (resolvedTheme) this.state.set('theme', resolvedTheme);
      // Clear style overlays from a previous design so we don't carry over
      // a Playfair type-pack into a brutalist template. Refs declared on
      // the new spec are resolved asynchronously below and re-set on land.
      this.state.set('palette', null);
      this.state.set('typePack', null);
      this.state.set('effectsPack', null);
      // Lift animations from the spec into state so canvas + animation
      // panel both see them. Empty object resets any prior design's anims.
      this.state.set('animations', spec.animations ?? {});
    });

    // Load the design's own font families (a mood may pick Orbitron / Bricolage
    // Grotesque on a layer) so the live editor matches the raster export instead
    // of falling back to a generic. Recurses groups + every page.
    ensureDesignFonts(designFontFamilies(spec));

    resolveStyleRefs(this.state, spec);

    // Auto-fit so layer corners are reachable inside the canvas-area.
    // Without this, a 1080×1080 design at 100% zoom puts the right/bottom
    // resize handles outside the visible canvas (clipped by overflow:hidden),
    // making them un-clickable. Double-rAF so the responsive grid template
    // has settled (narrow viewports rearrange .properties-panel etc.) before
    // we read container width.
    requestAnimationFrame(() => requestAnimationFrame(() => this.canvas?.fitToScreen?.()));
  }

  /** Parse and show a design. Async: the YAML parser loads on demand (schema/parser-lazy.ts). */
  async loadFromYAML(yamlSource: string): Promise<void> {
    const { parseDesign } = await loadParser();
    this.loadDesign(parseDesign(yamlSource));
  }

  async getYAML(): Promise<string> {
    const { serializeYAML } = await loadParser();
    const design = this.state.get().design; // read after the await: the latest edit is saved
    if (!design) return '';
    // As authored, never the frame on the canvas (motion-player.ts); the animations mirror refreshed, never the one loaded.
    return serializeYAML(withAnimationMirror(this.motionPlayer.authoredDesign(design)));
  }

  /** Manual save (Ctrl+S / Save button). Persists through the active sink — the
   *  server design path or an opened local file — or, for a brand-new design
   *  with no backing file yet, saves it INTO the library. Returns true when the
   *  save was handled, so the caller skips the legacy file-download fallback. */
  async saveToActiveTarget(): Promise<boolean> {
    const { showToast } = await import('../utils/toast');
    // Server-backed design (opened from / saved into the library).
    if (this.serverDesignRel) {
      try {
        await this.putDesignToServer(this.serverDesignRel, await this.getYAML());
        this.state.set('dirty', false, false);
        showToast('Saved', 'success');
      } catch {
        showToast('Save failed — auto-save will retry', 'error');
      }
      return true;
    }
    // A local file opened via the picker — flush to its handle.
    if (this.autoSave.hasSink()) {
      this.autoSave.markDirty();
      const ok = await this.autoSave.saveNow();
      showToast(ok ? 'Saved' : 'Save failed', ok ? 'success' : 'error');
      return true;
    }
    // Brand-new design with no backing file — save it into the library.
    return this.saveNewToLibrary();
  }

  /** First save of an unsaved design: name it and write it into the library
   *  under drafts/, then keep auto-saving there. */
  private async saveNewToLibrary(): Promise<boolean> {
    const design = this.state.get().design;
    if (!design) return false;
    const suggested = (design.meta?.name ?? 'untitled').trim() || 'untitled';
    const input = typeof window !== 'undefined' && typeof window.prompt === 'function'
      ? window.prompt('Save to library as:', suggested)
      : suggested;
    if (input === null) return true; // cancelled — handled, no download fallback
    const slug = input.trim().replace(/[^a-z0-9_-]+/gi, '-').replace(/^-+|-+$/g, '').toLowerCase() || 'untitled';
    // The library enumerates <project>/designs/*.design.yaml — write under a
    // designs/ subdir of the drafts project so the new design shows up there.
    const rel = `drafts/designs/${slug}.design.yaml`;
    const { showToast } = await import('../utils/toast');
    try {
      await this.putDesignToServer(rel, await this.getYAML());
      this.serverDesignRel = rel;
      this.autoSave.setServerSink((y) => this.putDesignToServer(rel, y));
      this.wireProjectAssets(rel);
      this.state.set('dirty', false, false);
      showToast(`Saved to library · ${rel}`, 'success');
    } catch {
      showToast('Save to library failed', 'error');
    }
    return true;
  }

  /** PUT the design YAML to its server file (creates the project dir if new). */
  private async putDesignToServer(rel: string, yaml: string): Promise<void> {
    const url = `/__project_files/${rel.split('/').map(encodeURIComponent).join('/')}`;
    const token = this.readEditorToken();
    const r = await fetch(url, {
      method: 'PUT',
      credentials: 'include',
      cache: 'no-store',
      headers: {
        'Content-Type': 'text/yaml; charset=utf-8',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: yaml,
    });
    if (!r.ok) throw new Error(`PUT ${url} → ${r.status}`);
  }

  /** Open the New-Design dialog (size / aspect-ratio picker), then build a fresh
   *  blank design at the chosen dimensions. */
  newDesignDialog(): void {
    const doc = this.state.get().design?.document;
    canvasResizeDialog.open(
      {
        width: doc?.width ?? 1080,
        height: doc?.height ?? 1080,
        dpi: doc?.dpi ?? 96,
        unit: (doc?.unit ?? 'px') as CanvasDocSpec['unit'],
      },
      (spec) => this.newBlankDesign(spec),
      { title: 'New Design', confirmLabel: 'Create' },
    );
  }

  /** Replace the canvas with a fresh blank design. Detaches the server-save
   *  target so the new design saves into the library on first save rather than
   *  overwriting whatever design was open before. */
  newBlankDesign(spec: CanvasDocSpec): void {
    const design = makeBlankDesign({
      width: spec.width, height: spec.height, unit: spec.unit, dpi: spec.dpi,
      now: new Date().toISOString(),
    });
    this.serverDesignRel = null;
    this.autoSave.setServerSink(null);
    this.state.set('currentPageIndex', 0, false);
    this.loadDesign(design);
    void import('../utils/toast').then(({ showToast }) => showToast('New blank design', 'success'));
  }

  printDesign(bleed = 0): void {
    openPrintWindow(this.state, { bleed, cropMarks: bleed > 0 });
  }

  exportSVG(): string {
    return this.canvas.exportSVG();
  }

  /** Live canvas DOM node (with JS-drawn charts/tables) — for high-fidelity export capture. */
  getCanvasExportNode(): HTMLElement | null {
    return this.canvas.getCanvasExportNode();
  }

  applyTheme(themeId: string): void {
    const theme = BUILTIN_THEMES[themeId];
    if (theme) this.state.set('theme', theme);
  }

  /**
   * Opens the catalog dialog and, on template pick, loads the resulting
   * design into the editor. Centralized here so toolbar, file-tree, and
   * any future surface all trigger the same flow.
   */
  openCatalog(): void {
    // Lazy chunk: the catalog dialog (+ template/theme/pack loaders) is heavy
    // and only needed once the user opens it — keep it out of the main entry
    // (CI enforces a 500KB main-bundle budget).
    void import('../ui/dialogs/catalog')
      .then(({ catalogDialog }) => catalogDialog.open({
        onOpen: async (design, label, picks) => {
          const { serializeYAML } = await loadParser();
          await this.loadFromYAML(serializeYAML(design));
          const current = this.state.get().design;
          if (current) current.meta.name = label.replace(/\..*$/, '');
          // Apply style overlay picks immediately so the canvas matches
          // the rail preview without waiting for the async ref resolver
          // started by loadDesign. The full specs are already cached by
          // the dialog's per-card lookups.
          if (picks?.palette)     this.state.set('palette',     picks.palette);
          if (picks?.typePack)    this.state.set('typePack',    picks.typePack);
          if (picks?.effectsPack) this.state.set('effectsPack', picks.effectsPack);
        },
      }))
      .catch(async (err: unknown) => {
        const { showToast } = await import('../utils/toast');
        showToast(`Catalog failed to load: ${(err as Error).message}`, 'warning');
      });
  }
}

/** The page was opened on a design (`?file=`) that will replace any starter content. */
function opensFile(): boolean {
  try { return typeof location !== 'undefined' && new URLSearchParams(location.search).has('file'); } catch { return false; }
}
