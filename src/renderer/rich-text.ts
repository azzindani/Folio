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
import { highlightMark } from './highlight-mark';

/** One run of a line. `x` is from the line's start (after its indent); `pin` = it follows a tab and is placed at x. */
export interface RichSegment { text: string; span: number; x: number; width: number; pin?: boolean }
/** `indent`: where the line starts past the layer's x; `top`: its offset below the first line (paragraph spacing included). */
export interface RichLine { segments: RichSegment[]; width: number; indent: number; top: number }
export interface RichLayout { lines: RichLine[]; fontSize: number; lineH: number }
/** px width of `text` in `span`'s face. The renderer's default reads the bundled width tables; a server caller may pass exact metrics. */
export type RichMeasure = (text: string, span: RichTextSpan, style: TextStyle) => number;

type Kind = 'word' | 'space' | 'tab' | 'br';
interface Token { text: string; span: number; kind: Kind; width: number }

/** The weight a span draws at: its own, bold → 700, else the paragraph's. */
export function spanWeight(span: RichTextSpan, style: TextStyle): number {
  if (typeof span.weight === 'number') return span.weight;
  if (span.bold) return 700;
  return typeof style.font_weight === 'number' ? style.font_weight : 400;
}

/** Width in px of `text` set in `span`'s face; falls back to the 0.52 em guess for unbundled faces. */
export const measureRun: RichMeasure = (text, span, style) => {
  const size = span.size ?? style.font_size ?? 16;
  const family = span.font_family ?? style.font_family;
  const track = typeof style.letter_spacing === 'number' ? style.letter_spacing : 0;
  const em = emMeasure(family, spanWeight(span, style), size, track);
  return em ? em(text) * size : [...text].length * size * 0.52 + Math.max(0, track) * [...text].length;
};

function tokenize(spans: readonly RichTextSpan[], style: TextStyle, measure: RichMeasure): Token[] {
  const out: Token[] = [];
  spans.forEach((span, i) => {
    for (const part of span.text.split(/(\n|\t| +)/)) {
      if (!part) continue;
      const kind: Kind = part === '\n' ? 'br' : part === '\t' ? 'tab' : /^ +$/.test(part) ? 'space' : 'word';
      // A run of spaces is kept as authored (xml:space="preserve"): a prop lines its columns up with them.
      const text = kind === 'br' || kind === 'tab' ? '' : part;
      out.push({ text, span: i, kind, width: text ? measure(text, span, style) : 0 });
    }
  });
  return out;
}

/**
 * Greedy word wrap of the runs, no line wider than `maxWidth` (no limit when absent).
 *
 * `style.hang` (px) sets a hanging indent: a paragraph's wrapped lines start that
 * far in, and a TAB on its first line jumps to the same place — so "a.\tthat the
 * protection…" is a lettered clause in ONE layer, not a letter layer and a text
 * layer lined up by hand. `style.paragraph_spacing` (px) opens a gap after each
 * explicit line break.
 */
export function layoutRichText(spans: readonly RichTextSpan[], style: TextStyle, maxWidth?: number, measure: RichMeasure = measureRun): RichLayout {
  const fontSize = style.font_size ?? 16;
  const lineH = fontSize * (style.line_height ?? 1.4);
  const hang = typeof style.hang === 'number' && style.hang > 0 ? style.hang : 0;
  const gap = typeof style.paragraph_spacing === 'number' ? style.paragraph_spacing : 0;
  const spaceW = measure(' ', spans[0] ?? { text: ' ' }, style);
  type Building = { toks: Token[]; indent: number; top: number; w: number };
  const lines: Building[] = [{ toks: [], indent: 0, top: 0, w: 0 }];
  const fits = (l: Building, add: number): boolean => !maxWidth || l.w + add <= maxWidth - l.indent;
  for (const t of tokenize(spans, style, measure)) {
    const line = lines[lines.length - 1] as Building;
    if (t.kind === 'br') { lines.push({ toks: [], indent: 0, top: line.top + lineH + gap, w: 0 }); continue; }
    const first = line.indent === 0;
    if (t.kind === 'tab') {
      // To the hang when it is still ahead; otherwise four spaces' worth.
      const to = hang && line.w < hang ? hang : line.w + spaceW * 4;
      line.toks.push({ ...t, width: to - line.w }); line.w = to; continue;
    }
    // Leading spaces stay on a paragraph's first line (authored); a wrapped line drops them.
    if (t.kind === 'space') { if (line.toks.length || first) { line.toks.push(t); line.w += t.width; } continue; }
    if (line.toks.some(k => k.kind === 'word') && !fits(line, t.width)) {
      while (line.toks.length && line.toks[line.toks.length - 1]?.kind === 'space') line.toks.pop();
      lines.push({ toks: [t], indent: hang, top: line.top + lineH, w: t.width }); continue;
    }
    line.toks.push(t); line.w += t.width;
  }
  return { fontSize, lineH, lines: lines.map(l => toLine(l.toks, l.indent, l.top)) };
}

/** Merge a line's tokens into runs (one per span; a tab starts a pinned run). */
function toLine(toks: Token[], indent: number, top: number): RichLine {
  while (toks.length && toks[toks.length - 1]?.kind === 'space') toks.pop();
  const segments: RichSegment[] = [];
  let x = 0, pin = false;
  for (const t of toks) {
    if (t.kind === 'tab') { x += t.width; pin = true; continue; }
    const last = segments[segments.length - 1];
    if (last && last.span === t.span && !pin) { last.text += t.text; last.width += t.width; }
    else segments.push({ text: t.text, span: t.span, x, width: t.width, ...(pin ? { pin: true } : {}) });
    x += t.width; pin = false;
  }
  return { segments, width: x, indent, top };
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
  const { fontSize } = layout;
  layout.lines.forEach((line, i) => {
    const room = box.width === undefined ? 0 : box.width - line.indent;
    const offset = line.indent + (box.width === undefined ? 0
      : align === 'center' ? (room - line.width) / 2 : align === 'right' ? room - line.width : 0);
    const baseline = box.y + fontSize + line.top;
    for (const seg of line.segments) {
      const mark = spans[seg.span]?.highlight;
      if (!mark || !seg.text.trim()) continue;
      g.appendChild(highlightMark(mark, style.highlight_style, {
        x: box.x + offset + seg.x, baseline, width: seg.width, fontSize, seed: `${i}:${seg.text}`,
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
      // A run after a tab is the one exception: it starts at the tab stop (the hang).
      const tspan = createSVGElement('tspan', seg.pin ? { x: box.x + offset + seg.x } : {});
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
