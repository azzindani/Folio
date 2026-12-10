import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { AssetPanelManager } from './asset-panel';
import { StateManager } from '../../editor/state';
import { PLACE_EVENT } from '../../editor/asset-drop';
import type { DesignSpec, Layer } from '../../schema/types';

// The editor's rail mounts the explorer docked: a picker (scope tabs, search,
// tiles), not the manager. The manager — tree, verbs, details — opens as a
// modal. Before this the rail held all three verb rows and 255 project rows
// above the files, and "Project assets" took over the whole screen.

const ASSETS = [
  { id: 'flat', path: 'assets/images/flat.png', kind: 'images', bytes: 2048, width: 800, height: 600 },
  { id: 'pa', path: 'lib/microsoft/logos/pa.svg', kind: 'images', folder: 'microsoft/logos', bytes: 700, width: 48, height: 48 },
];

let container: HTMLElement;
let state: StateManager;

async function until(cond: () => boolean, ms = 2000): Promise<void> {
  const deadline = Date.now() + ms;
  while (!cond() && Date.now() < deadline) await new Promise(r => setTimeout(r, 5));
}

async function openDocked(): Promise<AssetPanelManager> {
  const panel = new AssetPanelManager(container, state, { docked: true });
  panel.setProject('demo', 'tok');
  await until(() => Boolean(container.querySelector('.ax-list')));
  return panel;
}

beforeEach(() => {
  container = document.createElement('div');
  document.body.appendChild(container);
  state = new StateManager();
  state.set('design', {
    _protocol: 'design/v1', meta: { id: 't', name: 'T', type: 'poster', created: '', modified: '' },
    document: { width: 1000, height: 1000, unit: 'px', dpi: 96 }, layers: [],
  } as unknown as DesignSpec);
  try { localStorage.removeItem('folio-assets:full'); } catch { /* storage blocked */ }
  vi.stubGlobal('fetch', vi.fn((url: string) => {
    const body = String(url).endsWith('/__projects')
      ? { ok: true, projects: [{ name: 'demo', designs: 1, assets: 1 }] }
      : String(url).endsWith('/__assets')
        ? { ok: true, assets: ASSETS, folders: [], library_folders: ['microsoft', 'microsoft/logos'] }
        : { ok: true };
    return Promise.resolve(new Response(JSON.stringify(body), { status: 200 }));
  }));
});
afterEach(() => { container.remove(); vi.unstubAllGlobals(); });

describe('Assets rail — docked picker', () => {
  it('shows scope tabs, search and tiles; no tree, no verb rows', async () => {
    await openDocked();
    expect(container.querySelector('.ax-compact')).not.toBeNull();
    expect([...container.querySelectorAll('.axc-tab')].map(t => t.textContent)).toEqual(['This project', 'Shared']);
    expect(container.querySelector('.ax-tree')).toBeNull();
    expect(container.querySelector('.ax-cmdbar')).toBeNull();
    expect(container.querySelector('.ax-list.medium')).not.toBeNull();
  });

  it('the Shared tab switches store', async () => {
    await openDocked();
    container.querySelectorAll<HTMLElement>('.axc-tab')[1]?.click();
    await until(() => container.querySelector('.axc-tab.on')?.textContent === 'Shared');
    expect(container.querySelector('.axc-tab.on')?.textContent).toBe('Shared');
  });

  it('Manage opens the full manager; Close goes back to the picker', async () => {
    await openDocked();
    container.querySelector<HTMLElement>('.ax-compact [data-cmd="full"]')?.click();
    expect(container.classList.contains('ax-full')).toBe(true);
    expect(container.querySelector('.ax-tree')).not.toBeNull();
    expect(container.querySelector('.ax-close')?.textContent).toContain('Close');
    container.querySelector<HTMLElement>('.ax-close')?.click();
    expect(container.classList.contains('ax-full')).toBe(false);
    expect(container.querySelector('.ax-compact')).not.toBeNull();
  });

  it('opening from the activity bar stays docked unless the manager was left open', async () => {
    const panel = await openDocked();
    panel.openForBrowsing();
    expect(container.classList.contains('ax-full')).toBe(false);
  });

  it('a drop on the canvas places the dragged asset centred on the drop point', async () => {
    await openDocked();
    // A 500px rendered page for a 1000px design: screen (250,260) → design (500,520).
    const host = document.createElement('div');
    host.className = 'canvas-svg-container';
    host.innerHTML = '<svg></svg>';
    document.body.appendChild(host);
    const svg = host.querySelector('svg');
    if (!svg) throw new Error('no svg');
    svg.getBoundingClientRect = (): DOMRect => ({ left: 0, top: 0, width: 500, height: 500, right: 500, bottom: 500, x: 0, y: 0, toJSON: () => ({}) });
    document.dispatchEvent(new CustomEvent(PLACE_EVENT, { detail: { paths: ['assets/images/flat.png'], clientX: 250, clientY: 260 } }));
    const placed = state.getCurrentLayers().at(-1) as (Layer & { src?: string; width: number; height: number }) | undefined;
    expect(placed?.src).toBe('assets/images/flat.png');
    expect((placed?.x ?? 0) + (placed?.width ?? 0) / 2).toBeCloseTo(500, 0);
    expect((placed?.y ?? 0) + (placed?.height ?? 0) / 2).toBeCloseTo(520, 0);
    host.remove();
  });
});
