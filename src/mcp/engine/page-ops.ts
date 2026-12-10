/**
 * Page-level ops for carousels — manage_design {op:"duplicate_page"} and {op:"master"}.
 *
 * A carousel is one desk across many slides: the next slide is usually the last
 * one plus a few marks, and every slide carries the same paper, grain, byline,
 * page number and vignette. Both used to mean re-sending the whole page — seven
 * copies of the same furniture, and a full desk payload for "page 2 + a strike".
 *
 * duplicate_page copies a page in place after itself. master writes the shared
 * elements ONCE on the design and stamps them into every page as two locked
 * groups (master_below first, master_above last), with {page}/{pages} filled in
 * per page. Stamped groups are ordinary layers, so every renderer, export and
 * the editor draw them with no special path; re-running master restamps all.
 */
import * as fs from 'fs';
import type { DesignSpec, Layer, Page, PageMaster } from '../../schema/types';
import type { ToolResult } from '../types';
import { resolveDesignPath, snapshot, readYAML, writeYAML, errResult, okResult, pOk, pInfo } from './utils';
import { expandShorthandLayers } from '../shorthand-parser';

type Node = Layer & { layers?: Layer[]; content?: { type?: string; value?: string; spans?: { text: string }[] } };
const BELOW = 'master_below', ABOVE = 'master_above';

const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T;

function walk(ls: Layer[] | undefined, fn: (l: Node) => void): void {
  for (const l of (ls ?? []) as Node[]) { fn(l); if (Array.isArray(l.layers)) walk(l.layers, fn); }
}

// ── duplicate_page ───────────────────────────────────────────

export function duplicatePage(a: { design_path: string; project_path?: string; page_id: string; new_page_id?: string; label?: string; rename_ids?: { from?: string; to?: string } }): ToolResult {
  const op = 'duplicate_page';
  const dPath = resolveDesignPath(a.design_path, a.project_path);
  if (!fs.existsSync(dPath)) return errResult(op, `Design not found: ${dPath}`, 'Check the design_path value.');
  const spec = readYAML<DesignSpec>(dPath);
  const pages = spec.pages ?? [];
  const at = pages.findIndex(p => p.id === a.page_id);
  const src = pages[at];
  if (!src) return errResult(op, `No page "${a.page_id}"`, `Pages: ${pages.map(p => p.id).join(', ') || 'none — duplicate_page is for carousels'}.`);
  const taken = new Set(pages.map(p => p.id));
  let id = a.new_page_id ?? `${src.id}-copy`;
  for (let n = 2; taken.has(id); n++) id = `${a.new_page_id ?? `${src.id}-copy`}-${n}`;
  const copy: Page = { ...clone(src), id, label: a.label ?? `${src.label ?? src.id} (copy)` };
  const from = a.rename_ids?.from, to = a.rename_ids?.to ?? '';
  let renamed = 0;
  if (from) walk(copy.layers, l => { if (l.id.startsWith(from)) { l.id = to + l.id.slice(from.length); renamed++; } });
  pages.splice(at + 1, 0, copy);
  const bak = snapshot(dPath);
  writeYAML(dPath, { ...spec, pages });
  return okResult(op, {
    page_id: id, position: at + 2, page_count: pages.length, ...(from ? { renamed_ids: renamed } : {}),
    progress: [pOk(`Copied "${src.id}" → "${id}"`, `position ${at + 2} of ${pages.length}${from ? ` · ${renamed} id(s) ${from}→${to}` : ''}`)],
    next_action: { tool: 'add_layers', params: { design_path: dPath, page_id: id }, remaining: -1,
      hint: `Build on the copy: add_layers {page_id:"${id}"} for new marks, patch_design pages[id=${id}].… to change what differs.` },
  }, bak);
}

// ── master ───────────────────────────────────────────────────

/** {page} and {pages} in a stamped text layer. */
function fillTokens(l: Node, page: number, total: number): void {
  if (l.type !== 'text' || !l.content) return;
  const sub = (s: string): string => s.replace(/\{page\}/g, String(page)).replace(/\{pages\}/g, String(total));
  if (typeof l.content.value === 'string') l.content.value = sub(l.content.value);
  for (const sp of l.content.spans ?? []) sp.text = sub(sp.text);
}

function stampGroup(id: string, layers: Layer[], spec: DesignSpec, index: number, total: number, skip: string[]): Layer {
  const kids = clone(layers).filter(l => !skip.includes(l.id));
  walk(kids, l => fillTokens(l, index + 1, total));
  return {
    id, type: 'group', locked: true, x: 0, y: 0,
    width: spec.document?.width ?? 1080, height: spec.document?.height ?? 1350, layers: kids,
  } as unknown as Layer;
}

/** Restamp the master into every page (or one): its groups replace any earlier stamp. Mutates `spec`. */
export function stampMaster(spec: DesignSpec, onlyPage?: string): number {
  const m = spec.master;
  const pages = spec.pages ?? [];
  let n = 0;
  pages.forEach((p, i) => {
    if (onlyPage && p.id !== onlyPage) return;
    const own = (p.layers ?? []).filter(l => l.id !== BELOW && l.id !== ABOVE);
    const skip = m?.skip?.[p.id] ?? [];
    const below = m?.below?.length ? [stampGroup(BELOW, m.below, spec, i, pages.length, skip)] : [];
    const above = m?.above?.length ? [stampGroup(ABOVE, m.above, spec, i, pages.length, skip)] : [];
    p.layers = [...below, ...own, ...above];
    n++;
  });
  return n;
}

// ── op:"master" ──────────────────────────────────────────────

type ShorthandIn = Parameters<typeof expandShorthandLayers>[0];

export function setMaster(a: { design_path: string; project_path?: string; below?: unknown[]; above?: unknown[]; skip?: Record<string, string[]> }): ToolResult {
  const op = 'master';
  const dPath = resolveDesignPath(a.design_path, a.project_path);
  if (!fs.existsSync(dPath)) return errResult(op, `Design not found: ${dPath}`, 'Check the design_path value.');
  const spec = readYAML<DesignSpec>(dPath);
  if (!spec.pages?.length) return errResult(op, 'master is for a paged design — this one has no pages', 'Put shared layers straight into layers[] on a single poster.');
  const prev = spec.master ?? {};
  const pick = (v: unknown[] | undefined, old: Layer[] | undefined): Layer[] | undefined =>
    v === undefined ? old : v.length ? expandShorthandLayers(v as ShorthandIn) : undefined;
  const master: PageMaster = { below: pick(a.below, prev.below), above: pick(a.above, prev.above), skip: a.skip ?? prev.skip };
  for (const k of ['below', 'above', 'skip'] as const) if (!master[k]) delete master[k];
  const unknownPages = Object.keys(master.skip ?? {}).filter(id => !spec.pages?.some(p => p.id === id));
  spec.master = master;
  const n = stampMaster(spec);
  const bak = snapshot(dPath);
  writeYAML(dPath, spec);
  const count = (ls?: Layer[]): number => ls?.length ?? 0;
  return okResult(op, {
    pages_stamped: n, below: count(master.below), above: count(master.above),
    progress: [
      pOk(`Master on ${n} page(s)`, `${count(master.below)} below · ${count(master.above)} above · {page}/{pages} filled per page`),
      ...(unknownPages.length ? [pInfo(`skip names unknown page(s): ${unknownPages.join(', ')}`)] : []),
    ],
    hint: 'Stamped as locked groups master_below / master_above. Edit the master with op:"master" again (restamps every page); append_page stamps new pages itself.',
  }, bak);
}
