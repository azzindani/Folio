// Shorthand fields the fixed per-type field lists used to drop: effects on any
// layer, and rich (span) content on a text layer.
//
// EFFECTS — shadows, blend mode, grain, blur and the photo treatments the
// renderer already draws (renderer/effects-renderer.ts).
//
// The expander built every layer from a fixed field list that never named
// `effects`, so `effects:{shadows:[…]}`, `effects:{blend_mode:"multiply"}` and
// `effects:{grain:0.4}` — all documented in the guide as "any layer" — were
// dropped on the way in without a note. A sheet of paper could not cast a
// shadow and a marker could not multiply over ink. This module reads the
// effects a model writes, in the spellings models reach for, and hands the
// renderer its own schema.
import type { Effects, RichTextSpan, Shadow, TextContent } from '../schema/types';

/** Shorthand keys this module consumes (kept off the passthrough copy). */
export const EFFECT_SHORTHAND_KEYS = ['effects', 'shadow', 'shadows', 'drop_shadow', 'box_shadow', 'blend_mode', 'blend', 'grain'] as const;

const num = (v: unknown): number | undefined => {
  if (typeof v === 'number' && Number.isFinite(v)) return v;
  if (typeof v === 'string' && /^-?\d+(\.\d+)?(px)?$/.test(v.trim())) return parseFloat(v);
  return undefined;
};

/** One CSS box-shadow ("0 14px 28px rgba(40,30,10,.16)") → a Shadow, or null. */
function cssShadow(text: string): Shadow | null {
  const colorMatch = /(rgba?\([^)]*\)|hsla?\([^)]*\)|#[0-9a-fA-F]{3,8}\b|[a-z]+$)/.exec(text.trim());
  const color = colorMatch?.[1] ?? 'rgba(0,0,0,0.25)';
  const rest = colorMatch ? text.replace(colorMatch[1] ?? '', ' ') : text;
  if (/\binset\b/.test(rest)) return null; // inner shadows are not drawn; drop rather than draw wrong
  const lens = (rest.match(/-?\d+(\.\d+)?(px)?/g) ?? []).map(s => parseFloat(s));
  if (lens.length < 2) return null;
  const [x = 0, y = 0, blur = 0, spread] = lens;
  return { x, y, blur, ...(spread !== undefined && spread > 0 ? { spread } : {}), color };
}

/** Split a CSS shadow list on the commas between shadows, not the ones inside rgba(). */
function splitCssList(text: string): string[] {
  const out: string[] = [];
  let depth = 0, cur = '';
  for (const ch of text) {
    if (ch === '(') depth++;
    if (ch === ')') depth = Math.max(0, depth - 1);
    if (ch === ',' && depth === 0) { out.push(cur); cur = ''; continue; }
    cur += ch;
  }
  if (cur.trim()) out.push(cur);
  return out;
}

/** Any shadow spelling → Shadow[]: an object, a list, or a CSS box-shadow string. */
export function toShadows(v: unknown): Shadow[] {
  if (v === undefined || v === null || v === false) return [];
  if (typeof v === 'string') return splitCssList(v).map(cssShadow).filter((s): s is Shadow => s !== null);
  if (Array.isArray(v)) return v.flatMap(toShadows);
  if (typeof v !== 'object') return [];
  const o = v as Record<string, unknown>;
  const x = num(o['x'] ?? o['dx'] ?? o['offset_x']) ?? 0;
  const y = num(o['y'] ?? o['dy'] ?? o['offset_y']) ?? 0;
  const blur = num(o['blur'] ?? o['radius']) ?? 0;
  const spread = num(o['spread']);
  const color = typeof o['color'] === 'string' ? o['color'] : 'rgba(0,0,0,0.25)';
  return [{ x, y, blur, ...(spread !== undefined && spread > 0 ? { spread } : {}), color }];
}

/**
 * The effects a shorthand layer asks for, as the renderer's Effects, or
 * undefined when it asks for none. Reads `effects:{…}` (with `shadow`/
 * `drop_shadow`/`box_shadow` accepted beside `shadows`) and the top-level
 * aliases `shadow`, `shadows`, `blend_mode`/`blend` and `grain`.
 */
export function expandEffects(sh: Record<string, unknown>): Effects | undefined {
  const raw = (sh['effects'] && typeof sh['effects'] === 'object' && !Array.isArray(sh['effects']))
    ? { ...(sh['effects'] as Record<string, unknown>) } : {};
  const shadows = [
    ...toShadows(raw['shadows']), ...toShadows(raw['shadow']), ...toShadows(raw['drop_shadow']), ...toShadows(raw['box_shadow']),
    ...toShadows(sh['shadows']), ...toShadows(sh['shadow']), ...toShadows(sh['drop_shadow']), ...toShadows(sh['box_shadow']),
  ];
  delete raw['shadow']; delete raw['drop_shadow']; delete raw['box_shadow']; delete raw['shadows'];
  const out: Record<string, unknown> = { ...raw };
  if (shadows.length) out['shadows'] = shadows;
  const blend = raw['blend_mode'] ?? raw['blend'] ?? sh['blend_mode'] ?? sh['blend'];
  delete out['blend'];
  if (typeof blend === 'string' && blend) out['blend_mode'] = blend;
  const grain = num(raw['grain'] ?? sh['grain']);
  if (grain !== undefined) out['grain'] = Math.max(0, Math.min(1, grain));
  return Object.keys(out).length ? (out as Effects) : undefined;
}

// ── Rich text ───────────────────────────────────────────────
// A paragraph with one phrase marked, set in italic or bolded is the most
// ordinary thing an editorial slide does, and the text case only ever built
// `{type:"plain"}` from `text`: `spans:[…]` and `content:{type:"rich"}` came
// through empty. Spans are read here; the renderer wraps them as one paragraph
// (renderer/rich-text.ts).

const SPAN_KEYS = ['text', 'bold', 'italic', 'color', 'size', 'font_family', 'highlight', 'weight', 'underline'] as const;

/** One authored span → a RichTextSpan (accepts `font` for font_family), or null when it has no text. */
function toSpan(v: unknown): RichTextSpan | null {
  if (typeof v === 'string') return v ? { text: v } : null;
  if (!v || typeof v !== 'object') return null;
  const o = v as Record<string, unknown>;
  const text = typeof o['text'] === 'string' ? o['text'] : typeof o['value'] === 'string' ? o['value'] : '';
  if (!text) return null;
  const span: Record<string, unknown> = { text };
  for (const k of SPAN_KEYS) if (k !== 'text' && o[k] !== undefined) span[k] = o[k];
  if (span['font_family'] === undefined && typeof o['font'] === 'string') span['font_family'] = o['font'];
  return span as unknown as RichTextSpan;
}

/** The content of a shorthand text layer: rich when it carries spans, plain otherwise. */
export function shorthandTextContent(sh: { text?: unknown; content?: unknown; spans?: unknown }): TextContent {
  const c = sh.content as { type?: unknown; spans?: unknown; value?: unknown } | string | undefined;
  const spansIn = Array.isArray(sh.spans) ? sh.spans
    : c && typeof c === 'object' && Array.isArray(c.spans) ? c.spans : null;
  if (spansIn) {
    const spans = spansIn.map(toSpan).filter((s): s is RichTextSpan => s !== null);
    if (spans.length) return { type: 'rich', spans };
  }
  const text = typeof sh.text === 'string' ? sh.text
    : typeof c === 'string' ? c
    : c && typeof c === 'object' && typeof c.value === 'string' ? c.value : '';
  return { type: 'plain', value: text };
}
