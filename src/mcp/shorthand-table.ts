// Shorthand → `table` layer. Split from shorthand-expand.ts (700-line budget).
// A table's `size` is its FONT size, never geometry: `pos` carries the box.
import type { Layer, TextStyle } from '../schema/types';
import type { ShorthandLayer } from './shorthand-helpers';

const num = (v: unknown): number | undefined => (typeof v === 'number' && Number.isFinite(v) ? v : undefined);
const str = (v: unknown): string | undefined => (typeof v === 'string' && v ? v : undefined);

export function expandTable(sh: ShorthandLayer, base: Record<string, unknown>): Layer {
  const s = sh as Record<string, unknown>;
  const rows = Array.isArray(s['rows']) ? (s['rows'] as unknown[]).map(r => (Array.isArray(r) ? r : [r])) : [];
  const style: TextStyle = { ...(typeof s['style'] === 'object' && s['style'] ? (s['style'] as TextStyle) : {}) };
  const fontSize = num(s['font_size']) ?? (typeof s['size'] === 'number' ? s['size'] : undefined);
  if (fontSize) style.font_size = fontSize;
  const font = str(s['font']) ?? str(s['font_family']);
  if (font) style.font_family = font;
  const weight = num(s['weight']) ?? num(s['font_weight']);
  if (weight) style.font_weight = weight;
  const color = str(s['color']);
  if (color) style.color = color;
  const out: Record<string, unknown> = { ...base, type: 'table', rows, ...(Object.keys(style).length ? { style } : {}) };
  for (const k of ['header', 'columns', 'align', 'sheet', 'fill', 'header_fill', 'header_color', 'grid', 'zebra', 'pad', 'cells', 'href']) {
    if (s[k] !== undefined) out[k] = s[k];
  }
  if (out['grid'] === undefined && str(s['stroke'])) out['grid'] = s['stroke']; // a rule colour by its usual name
  return out as unknown as Layer;
}
