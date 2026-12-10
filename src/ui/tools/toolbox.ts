import { type StateManager, type EditorState, type ToolId } from '../../editor/state';
import { chromeIcon } from '../../editor/chrome-icons';

interface ToolDef {
  id: ToolId;
  icon: string;
  label: string;
  /** The key keyboard.ts binds to this tool; '' when there is none. Shown in
   *  the tooltip, so it must be true — the bar once advertised H, P (twice),
   *  F and I while only V R C T L were bound. */
  key: string;
  group?: string;   // separator before this item within a group
}

const TOOLS: ToolDef[] = [
  // Selection
  { id: 'select',     icon: chromeIcon('cursor'),  label: 'Select',      key: 'V' },
  { id: 'hand',       icon: chromeIcon('hand'),    label: 'Pan',         key: 'H' },

  // Shapes — one button on the bar, the rest in its flyout
  { id: 'rect',       icon: chromeIcon('square'),  label: 'Rectangle',   key: 'R', group: 'shapes' },
  { id: 'circle',     icon: chromeIcon('circle'),  label: 'Ellipse',     key: 'C', group: 'shapes' },
  { id: 'polygon',    icon: chromeIcon('hexagon'), label: 'Polygon',     key: '',  group: 'shapes' },
  { id: 'star',       icon: chromeIcon('star'),    label: 'Star',        key: '',  group: 'shapes' },
  { id: 'line',       icon: chromeIcon('line'),    label: 'Line',        key: 'L', group: 'shapes' },
  { id: 'arrow',      icon: chromeIcon('arrow'),   label: 'Arrow',       key: '',  group: 'shapes' },

  // Drawing
  { id: 'pen',        icon: chromeIcon('pen'),     label: 'Pen',         key: 'P', group: 'draw' },

  // Content
  { id: 'frame',      icon: chromeIcon('frame'),   label: 'Frame',       key: 'F', group: 'content' },
  { id: 'text',       icon: chromeIcon('text'),    label: 'Text',        key: 'T', group: 'content' },
  { id: 'image',      icon: chromeIcon('image'),   label: 'Image',       key: '',  group: 'content' },

  // Color
  { id: 'eyedropper', icon: chromeIcon('eyedropper'), label: 'Eyedropper', key: 'I', group: 'color' },
];

const SHAPES = TOOLS.filter(t => t.group === 'shapes');
const isShape = (id: ToolId): boolean => SHAPES.some(s => s.id === id);

/** Tooltip text: label, then the key in brackets (labelOf in mobile-panels strips it). */
const tip = (t: ToolDef): string => t.key ? `${t.label} (${t.key})` : t.label;

export class ToolboxManager {
  private container: HTMLElement;
  private state: StateManager;
  /** The shape the bar's shape button stands for — the last one used. */
  private shape: ToolDef = SHAPES[0] ?? TOOLS[0]!;

  constructor(container: HTMLElement, state: StateManager) {
    this.container = container;
    this.state = state;
    this.build();
    this.state.subscribe(this.onStateChange.bind(this));
    document.addEventListener('click', e => {
      if (!(e.target as HTMLElement).closest('.tool-group')) this.toggleFlyout(false);
    });
    document.addEventListener('keydown', e => { if (e.key === 'Escape') this.toggleFlyout(false); });
  }

  private build(): void {
    this.container.innerHTML = '';
    let lastGroup: string | undefined;
    for (const tool of TOOLS) {
      if (tool.group && tool.group !== lastGroup) {
        lastGroup = tool.group;
        const sep = document.createElement('div');
        sep.className = 'tool-section-sep';
        this.container.appendChild(sep);
        if (tool.group === 'shapes') this.container.appendChild(this.shapeGroup());
      }
      if (tool.group === 'shapes') continue;
      this.container.appendChild(this.button(tool));
    }
    this.updateActive(this.state.get().activeTool);
  }

  private button(tool: ToolDef, cls = ''): HTMLButtonElement {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `tool-btn${cls ? ` ${cls}` : ''}`;
    btn.dataset['tool'] = tool.id;
    btn.title = tip(tool);
    btn.setAttribute('aria-label', tool.label);
    btn.innerHTML = tool.icon;
    // Read the id off the node: the shape button changes which tool it stands for.
    btn.addEventListener('click', () => {
      this.state.set('activeTool', (btn.dataset['tool'] ?? tool.id) as ToolId, false);
      this.toggleFlyout(false);
    });
    return btn;
  }

  /**
   * Six shape tools were six buttons on a floating bar that has to fit over the
   * canvas. Now: one button showing the last shape used (click → that shape),
   * and a caret that opens the rest with their names and keys. The flyout's
   * rows are real .tool-btn elements, so the phone's Tools sheet (which reads
   * every .tool-btn) still lists every shape — the bar button is excluded there.
   */
  private shapeGroup(): HTMLElement {
    const group = document.createElement('div');
    group.className = 'tool-group';
    const main = this.button(this.shape, 'tool-shape-main');
    const caret = document.createElement('button');
    caret.type = 'button';
    caret.className = 'tool-caret';
    caret.title = 'Shapes';
    caret.setAttribute('aria-label', 'More shapes');
    caret.setAttribute('aria-haspopup', 'menu');
    caret.setAttribute('aria-expanded', 'false');
    caret.innerHTML = chromeIcon('chevron', 10);
    caret.addEventListener('click', e => { e.stopPropagation(); this.toggleFlyout(); });
    const fly = document.createElement('div');
    fly.className = 'tool-flyout';
    fly.setAttribute('role', 'menu');
    fly.hidden = true;
    for (const s of SHAPES) {
      const row = this.button(s, 'tool-fly-item');
      row.setAttribute('role', 'menuitemradio');
      row.innerHTML = `${s.icon}<span class="tool-fly-l">${s.label}</span>${s.key ? `<kbd class="tool-fly-k">${s.key}</kbd>` : ''}`;
      fly.appendChild(row);
    }
    group.append(main, caret, fly);
    return group;
  }

  private toggleFlyout(open?: boolean): void {
    const fly = this.container.querySelector<HTMLElement>('.tool-flyout');
    const caret = this.container.querySelector<HTMLElement>('.tool-caret');
    if (!fly || !caret) return;
    const next = open ?? fly.hidden;
    fly.hidden = !next;
    caret.setAttribute('aria-expanded', String(next));
  }

  private onStateChange(state: EditorState, changedKeys: (keyof EditorState)[]): void {
    if (changedKeys.includes('activeTool')) {
      this.updateActive(state.activeTool);
    }
  }

  private updateActive(activeTool: ToolId): void {
    // Picking a shape (bar, flyout or key) makes it the one the bar shows.
    const picked = isShape(activeTool) ? SHAPES.find(s => s.id === activeTool) : undefined;
    const main = this.container.querySelector<HTMLButtonElement>('.tool-shape-main');
    if (picked && main && picked !== this.shape) {
      this.shape = picked;
      main.dataset['tool'] = picked.id;
      main.title = tip(picked);
      main.setAttribute('aria-label', picked.label);
      main.innerHTML = picked.icon;
    }
    this.container.querySelectorAll<HTMLButtonElement>('.tool-btn').forEach(btn => {
      btn.classList.toggle('active', btn.dataset['tool'] === activeTool);
    });
  }
}
