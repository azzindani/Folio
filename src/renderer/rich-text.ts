// Rich text — one paragraph of styled runs that WRAPS as a paragraph.
//
// The old `rich` branch drew every span into a single <text> on one line, so a
// sentence with one marked phrase ran straight off its box, and a span could
// not carry a highlight at all. An editorial slide sets exactly that: a clause
// of a law with three words under a marker. This lays the runs out word by
// word with each run's own face (utils/font-widths — the bundled faces' real
// advances), then draws one <text> per line with a <tspan> per run, and puts a
// marker band behind each highlighted run, sized to its measured width.
import type { RichTextSpan, TextStyle } from '../schema/types';
import { createSVGElement } from './svg-utils';
import { emMeasure } from '../utils/font-widths';
import { cssFontFamily } from './css-font-family';

export interface RichSegment { text: string; span: number; x: number; width: number }
export interface RichLine { segments: RichSegment[]; width: number }
export interface RichLayout { lines: RichLine[]; fontSize: number; lineH: number }

interface Token { text: string; span: number; space: boolean; width: number; br: boolean }

/** The weight a span draws at: its own, bold → 700, else the paragraph's. */
export function spanWeight(span: RichTextSpan, style: TextStyle): number {
  if (typeof span.weight === 'number') return span.weight;
  if (span.bold) return 700;
  return typeof style.font_weight === 'number' ? style.font_weight : 400;
}

/** Width in px of `text` set in `span`'s face; falls back to the 0.52 em guess for unbundled faces. */
function measure(text: string, span: RichTextSpan, style: TextStyle): number {
  const size = span.size ?? style.font_size ?? 16;
  const family = span.font_family ?? style.font_family;
  const track = typeof style.letter_spacing === 'number' ? style.letter_spacing : 0;
  const em = emMeasure(family, spanWeight(span, style), size, track);
  return em ? em(text) * size : [...text].length * size * 0.52 + Math.max(0, track) * [...text].length;
}

function tokenize(spans: readonly RichTextSpan[], style: TextStyle): Token[] {
  const out: Token[] = [];
  spans.forEach((span, i) => {
    for (const part of span.text.split(/(\n|[ \t]+)/)) {
      if (!part) continue;
      if (part === '\n') { out.push({ text: '', span: i, space: false, width: 0, br: true }); continue; }
      const space = /^[ \t]+$/.test(part);
      // A run of spaces is kept as authored (the element is xml:space="preserve"):
      // a prop lines its columns up with them, and collapsing to one ran them together.
      const text = space ? part.replace(/\t/g, '    ') : part;
      out.push({ text, span: i, space, width: measure(text, span, style), br: false });
    }
  });
  return out;
}

/** Greedy word wrap of the runs into lines no wider than `maxWidth` (no limit when absent). */
export function layoutRichText(spans: readonly RichTextSpan[], style: TextStyle, maxWidth?: number): RichLayout {
  const fontSize = style.font_size ?? 16;
  const lineH = fontSize * (style.line_height ?? 1.4);
  const lines: Token[][] = [[]];
  let w = 0;
  for (const t of tokenize(spans, style)) {
    const line = lines[lines.length - 1] ?? [];
    if (t.br) { lines.push([]); w = 0; continue; }
    if (t.space) { if (line.length) { line.push(t); w += t.width; } continue; }
    if (maxWidth && line.length && w + t.width > maxWidth) {
      while (line.length && line[line.length - 1]?.space) line.pop(); // no trailing space on a wrapped line
      lines.push([t]); w = t.width; continue;
    }
    line.push(t); w += t.width;
  }
  return {
    fontSize, lineH,
    lines: lines.map(toks => {
      while (toks.length && toks[toks.length - 1]?.space) toks.pop();
      const segments: RichSegment[] = [];
      let x = 0;
      for (const t of toks) {
        const last = segments[segments.length - 1];
        if (last && last.span === t.span) { last.text += t.text; last.width += t.width; }
        else segments.push({ text: t.text, span: t.span, x, width: t.width });
        x += t.width;
      }
      return { segments, width: x };
    }),
  };
}

/**
 * Draw a laid-out paragraph into `g`. `x`/`y` is the layer's top-left, `width`
 * its box (for centre/right alignment), `fill` the paragraph colour already
 * resolved. Highlight bands go in first so the words sit on top of them.
 */
export function drawRichText(
  g: SVGElement, spans: readonly RichTextSpan[], style: TextStyle,
  box: { x: number; y: number; width?: number }, fill: string,
): void {
  const layout = layoutRichText(spans, style, box.width);
  const align = style.text_align ?? style.align;
  const { fontSize, lineH } = layout;
  layout.lines.forEach((line, i) => {
    const offset = box.width === undefined ? 0
      : align === 'center' ? (box.width - line.width) / 2 : align === 'right' ? box.width - line.width : 0;
    const baseline = box.y + fontSize + i * lineH;
    for (const seg of line.segments) {
      const mark = spans[seg.span]?.highlight;
      if (!mark || !seg.text.trim()) continue;
      const pad = fontSize * 0.1;
      g.appendChild(createSVGElement('rect', {
        x: box.x + offset + seg.x - pad, y: baseline - fontSize * 0.78,
        width: seg.width + pad * 2, height: fontSize * 0.98, fill: mark, rx: fontSize * 0.08,
      }));
    }
    const textEl = createSVGElement('text', { x: box.x + offset, y: baseline });
    textEl.setAttribute('font-family', cssFontFamily(style.font_family ?? 'Inter, sans-serif'));
    textEl.setAttribute('font-size', String(fontSize));
    textEl.setAttribute('font-weight', String(style.font_weight ?? 400));
    textEl.setAttribute('fill', fill);
    textEl.setAttributeNS('http://www.w3.org/XML/1998/namespace', 'xml:space', 'preserve');
    textEl.setAttribute('style', 'white-space:pre'); // SVG 2 browsers read this, not xml:space
    if (typeof style.letter_spacing === 'number' && style.letter_spacing) textEl.setAttribute('letter-spacing', `${style.letter_spacing}px`);
    // The layer's decoration (an underlined link line) — the rich path used to drop it.
    if (style.text_decoration && style.text_decoration !== 'none') textEl.setAttribute('text-decoration', style.text_decoration);
    for (const seg of line.segments) {
      const span = spans[seg.span];
      if (!span) continue;
      // Runs FLOW from the line start; only the line itself is pinned. Pinning every run at
      // its measured x made words collide wherever the viewer's face ran wider than the
      // bundled one the layout measures (the editor's web Source Serif 4: "thehardest").
      // Where the faces match (every export) the flow lands exactly on the measured x.
      const tspan = createSVGElement('tspan');
      tspan.textContent = seg.text;
      if (span.font_family) tspan.setAttribute('font-family', cssFontFamily(span.font_family));
      // bold:true keeps the "bold" keyword it always wrote; a numeric weight is written as given.
      if (typeof span.weight === 'number') tspan.setAttribute('font-weight', String(span.weight));
      else if (span.bold) tspan.setAttribute('font-weight', 'bold');
      if (span.italic) tspan.setAttribute('font-style', 'italic');
      if (span.underline) tspan.setAttribute('text-decoration', 'underline');
      if (span.color) tspan.setAttribute('fill', span.color);
      if (span.size) tspan.setAttribute('font-size', String(span.size));
      textEl.appendChild(tspan);
    }
    g.appendChild(textEl);
  });
}
