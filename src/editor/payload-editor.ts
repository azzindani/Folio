import { StateManager, type EditorState } from './state';
import { loadParser, type Parser } from '../schema/parser-lazy';
import { validateDesignSpec } from '../schema/validator';
type MonacoEditor = import('monaco-editor').editor.IStandaloneCodeEditor;
type MonacoModule = typeof import('monaco-editor');

export class PayloadEditor {
  private container: HTMLElement;
  private state: StateManager;
  private editor: MonacoEditor | null = null;
  private monaco: MonacoModule | null = null;
  /** The YAML parser, loaded with Monaco (schema/parser-lazy.ts); the sync paths run only once the editor exists. */
  private parser: Parser | null = null;
  private isUpdatingFromState = false;
  private isUpdatingFromEditor = false;
  private debounceTimer: ReturnType<typeof setTimeout> | null = null;
  private markers: import('monaco-editor').editor.IMarkerData[] = [];
  private loading: Promise<void> | null = null;

  constructor(container: HTMLElement, state: StateManager) {
    this.container = container;
    this.state = state;
    this.state.subscribe(this.onStateChange.bind(this));
    if (state.get().mode === 'payload') this.ensureLoaded();
  }

  /**
   * Load Monaco the first time Payload mode is opened — never at startup. It is
   * a 3.6 MB chunk (~1 MB gzipped) whose parse was the longest task when a
   * phone opened the editor, for a view most sessions never open.
   */
  ensureLoaded(): Promise<void> {
    this.loading ??= this.init().then(() => { this.editor?.layout(); }).catch(() => {
      this.loading = null; // let a later visit try again
      void import('../utils/toast').then(({ showToast }) => {
        showToast('Payload editor unavailable — visual mode only', 'warning');
      });
    });
    return this.loading;
  }

  async init(): Promise<void> {
    [this.monaco, this.parser] = await Promise.all([import('monaco-editor'), loadParser()]);

    // Configure YAML-like behavior (Monaco doesn't have native YAML mode,
    // but plaintext with custom highlights works)
    const uiTheme = document.documentElement.getAttribute('data-theme') ?? 'dark';
    this.editor = this.monaco.editor.create(this.container, {
      value: '', // filled from the design by syncFromState below
      language: 'yaml',
      theme: uiTheme === 'light' ? 'vs' : 'vs-dark',
      fontSize: 13,
      fontFamily: 'JetBrains Mono, Fira Code, monospace',
      lineNumbers: 'on',
      minimap: { enabled: false },
      scrollBeyondLastLine: false,
      automaticLayout: true,
      tabSize: 2,
      wordWrap: 'on',
      renderWhitespace: 'selection',
      bracketPairColorization: { enabled: true },
      padding: { top: 8, bottom: 8 },
    });

    // Listen for changes in the editor
    this.editor.onDidChangeModelContent(() => {
      if (this.isUpdatingFromState) return;
      this.scheduleSync();
    });

    // Set initial content
    this.syncFromState();
  }

  private scheduleSync(): void {
    if (this.debounceTimer) clearTimeout(this.debounceTimer);
    this.debounceTimer = setTimeout(() => this.syncToState(), 300);
  }

  private syncToState(): void {
    if (!this.editor || !this.monaco || !this.parser) return;
    const { parseDesign } = this.parser;

    const yamlSource = this.editor.getValue();
    this.isUpdatingFromEditor = true;

    try {
      const spec = parseDesign(yamlSource);
      const errors = validateDesignSpec(spec);

      // Update markers (inline error indicators)
      this.updateMarkers(errors);

      // Only update design if no critical errors
      const criticalErrors = errors.filter(e => e.severity === 'error');
      if (criticalErrors.length === 0) {
        this.state.batch(() => {
          this.state.set('yamlSource', yamlSource, false);
          this.state.set('design', spec);
          this.state.set('dirty', true, false);
        });
      } else {
        this.state.set('yamlSource', yamlSource, false);
      }
    } catch (err) {
      // Parse error — show inline in Monaco
      const parseErr = err as { line?: number; column?: number; message?: string };
      this.setParseErrorMarker(
        parseErr.line ?? 0,
        parseErr.column ?? 0,
        parseErr.message ?? 'YAML parse error',
      );
    }

    this.isUpdatingFromEditor = false;
  }

  private syncFromState(): void {
    if (!this.editor || !this.parser || this.isUpdatingFromEditor) return;

    const { design } = this.state.get();
    if (!design) return;

    this.isUpdatingFromState = true;
    const yaml = this.parser.serializeYAML(design);
    const currentValue = this.editor.getValue();

    if (yaml !== currentValue) {
      // Preserve cursor position
      const position = this.editor.getPosition();
      this.editor.setValue(yaml);
      if (position) {
        this.editor.setPosition(position);
      }
    }

    this.isUpdatingFromState = false;
  }

  private updateMarkers(errors: { severity: string; path: string; message: string }[]): void {
    if (!this.monaco || !this.editor) return;

    this.markers = errors.map(err => ({
      severity: err.severity === 'error'
        ? this.monaco!.MarkerSeverity.Error
        : this.monaco!.MarkerSeverity.Warning,
      message: `${err.path}: ${err.message}`,
      startLineNumber: 1,
      startColumn: 1,
      endLineNumber: 1,
      endColumn: 1,
    }));

    const model = this.editor.getModel();
    if (model) {
      this.monaco.editor.setModelMarkers(model, 'design-validator', this.markers);
    }
  }

  private setParseErrorMarker(line: number, column: number, message: string): void {
    if (!this.monaco || !this.editor) return;

    const model = this.editor.getModel();
    if (model) {
      this.monaco.editor.setModelMarkers(model, 'design-validator', [{
        severity: this.monaco.MarkerSeverity.Error,
        message,
        startLineNumber: Math.max(1, line + 1),
        startColumn: Math.max(1, column + 1),
        endLineNumber: Math.max(1, line + 1),
        endColumn: Math.max(1, column + 2),
      }]);
    }
  }

  private onStateChange(state: EditorState, changedKeys: (keyof EditorState)[]): void {
    if (changedKeys.includes('design') && !this.isUpdatingFromEditor) {
      this.syncFromState();
    }

    if (changedKeys.includes('mode')) {
      this.container.style.display = state.mode === 'payload' ? 'block' : 'none';
      if (state.mode === 'payload') {
        if (this.editor) this.editor.layout();
        else void this.ensureLoaded();
      }
    }
  }

  setTheme(uiTheme: string): void {
    if (!this.monaco) return;
    this.monaco.editor.setTheme(uiTheme === 'light' ? 'vs' : 'vs-dark');
  }

  show(): void {
    this.container.style.display = 'block';
    if (!this.editor) { void this.ensureLoaded(); return; }
    this.editor.layout();
    this.syncFromState();
  }

  hide(): void {
    this.container.style.display = 'none';
  }

  dispose(): void {
    this.editor?.dispose();
    if (this.debounceTimer) clearTimeout(this.debounceTimer);
  }

  getErrors(): typeof this.markers {
    return this.markers;
  }
}
