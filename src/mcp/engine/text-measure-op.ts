/**
 * manage_design {op:"measure"} — how big text really is, before it is placed.
 *
 * Laying out a slide by hand meant guessing: will this headline fit 920 px at
 * 150 px in the italic face, how many lines will this clause wrap to in 554 px,
 * where on the canvas does the word "and" land on a page tilted 2.5°. Each was
 * answered with a throwaway script outside Folio. The spatial math is the
 * engine's job (CLAUDE.md §0.4), so it answers here:
 *
 *  • free text  — the lines the renderer will break it into, each line's exact
 *    width from the font files (italic face included), and the block height.
 *  • layer_id   — the same for a placed text layer, with each line's box on the
 *    CANVAS (after every rotation above it); `find` locates a phrase in it.
 */
import * as fs from 'fs';
import * as path from 'path';
import type { DesignSpec, Layer, RichTextSpan, TextStyle } from '../../schema/types';
import type { ToolResult } from '../types';
import { resolveDesignPath, readYAML, errResult, okResult, pOk, pWarn } from './utils';
import { layoutRichText, measureRun, spanWeight, type RichLayout, type RichMeasure } from '../../renderer/rich-text';
import { metricsForFamily, charOffsets, numericWeight } from '../../utils/font-metrics';
import { fontsDir, projectFontsDir, libraryFontEntries } from './fonts';
import { shorthandTextContent } from '../shorthand-fields';
import { boundsOf, canvasCorners, findWithAncestors, roundBox, roundPt, totalRotation, type Box } from '../../utils/world-geometry';

export interface MeasureArgs {
  project_path?: string; design_path?: string; layer_id?: string; find?: string;
  text?: string; spans?: unknown; font?: string; size?: number; weight?: number; italic?: boolean;
  letter_spacing?: number; width?: number; line_height?: number; hang?: number; paragraph_spacing?: number;
}

const r1 = (v: number): number => Math.round(v * 10) / 10;

/** Every folder a face can come from: the bundle, the project's fonts, the shared library's. */
function fontDirs(projectDir?: string): string[] {
  const lib = [...new Set(libraryFontEntries().map(e => path.dirname(e.file)))];
  return [fontsDir(), projectFontsDir(projectDir) ?? '', ...lib].filter(Boolean);
}

/** Exact widths from the font files; the renderer's table where a face has no readable file. */
function exactMeasurer(dirs: string[], exact: { all: boolean }): RichMeasure {
  return (text, span, style) => {
    const family = (span.font_family ?? style.font_family ?? '').split(',')[0]?.replace(/["']/g, '').trim() ?? '';
    const italic = span.italic === true || style.font_style === 'italic';
    const m = family ? metricsForFamily(family, dirs, numericWeight(spanWeight(span, style)), italic) : null;
    if (!m) { exact.all = false; return measureRun(text, span, style); }
    const track = typeof style.letter_spacing === 'number' ? style.letter_spacing : 0;
    return charOffsets(text, span.size ?? style.font_size ?? 16, m, 0.54, track).total;
  };
}

interface LineOut { text: string; width: number; indent: number; top: number; baseline: number }

/** Where each run starts and ends, exactly: runs flow, a run after a tab starts at its stop. */
function runXs(segs: RichLayout['lines'][number]['segments'], spans: RichTextSpan[], style: TextStyle, measure: RichMeasure): { x0: number; x1: number }[] {
  let x = 0;
  return segs.map(s => {
    if (s.pin) x = s.x;
    const x0 = x; x += measure(s.text, spans[s.span] ?? { text: '' }, style);
    return { x0, x1: x };
  });
}

/** The renderer's line breaks, each line measured exactly. */
function measureLines(spans: RichTextSpan[], style: TextStyle, width: number | undefined, measure: RichMeasure): { layout: RichLayout; lines: LineOut[] } {
  const layout = layoutRichText(spans, style, width);
  const lines = layout.lines.map(l => {
    const xs = runXs(l.segments, spans, style, measure);
    const w = xs.length ? (xs[xs.length - 1]?.x1 ?? 0) : 0;
    return { text: l.segments.map(s => s.text).join(''), width: r1(w), indent: l.indent, top: r1(l.top), baseline: r1(layout.fontSize + l.top) };
  });
  return { layout, lines };
}

/** Free text: the spans and style the arguments describe. */
function freeText(a: MeasureArgs): { spans: RichTextSpan[]; style: TextStyle } | null {
  const content = shorthandTextContent({ text: a.text, spans: a.spans });
  const spans = content.type === 'rich' ? content.spans : content.type === 'plain' && content.value ? [{ text: content.value }] : [];
  if (!spans.length) return null;
  const style: TextStyle = { font_size: a.size ?? 16 };
  if (a.font) style.font_family = a.font;
  if (a.weight) style.font_weight = a.weight;
  if (a.italic) style.font_style = 'italic';
  if (typeof a.letter_spacing === 'number') style.letter_spacing = a.letter_spacing;
  if (typeof a.line_height === 'number') style.line_height = a.line_height;
  if (typeof a.hang === 'number') style.hang = a.hang;
  if (typeof a.paragraph_spacing === 'number') style.paragraph_spacing = a.paragraph_spacing;
  return { spans, style };
}

export function measureText(a: MeasureArgs): ToolResult {
  const op = 'measure';
  if (a.layer_id) return measureLayer(a);
  const t = freeText(a);
  if (!t) return errResult(op, 'Nothing to measure', 'Pass text (or spans) with font and size — or design_path + layer_id for a placed layer.');
  const exact = { all: true };
  const { layout, lines } = measureLines(t.spans, t.style, a.width, exactMeasurer(fontDirs(a.project_path), exact));
  const height = lines.length ? (lines[lines.length - 1]?.top ?? 0) + layout.lineH : 0;
  const widest = Math.max(0, ...lines.map(l => l.indent + l.width));
  return okResult(op, {
    lines, line_count: lines.length, widest: r1(widest), height: r1(height), line_height_px: r1(layout.lineH),
    ...(a.width ? { fits: widest <= a.width } : {}), exact: exact.all,
    progress: [exact.all ? pOk('Measured from the font files', `${lines.length} line(s), widest ${r1(widest)} px`)
      : pWarn('Some faces had no readable file', 'Those widths come from the renderer\'s table — close, not exact.')],
    note: 'baseline = px below the layer\'s y where each line sits (a text layer\'s first baseline is y + size). Widths are advances, letter-spacing included.',
  });
}

type Node = Layer & { layers?: Layer[] };

/** The layer with its ancestors, searching the design's layers then every page's. */
function locate(spec: DesignSpec, id: string): { layer: Node; ancestors: Node[]; page_id?: string } | null {
  const top = findWithAncestors((spec.layers ?? []) as Node[], id);
  if (top) return top;
  for (const p of spec.pages ?? []) {
    const hit = findWithAncestors((p.layers ?? []) as Node[], id);
    if (hit) return { ...hit, page_id: p.id };
  }
  return null;
}

function measureLayer(a: MeasureArgs): ToolResult {
  const op = 'measure';
  if (!a.design_path) return errResult(op, 'layer_id needs design_path', 'Pass design_path (and project_path for a relative path).');
  const dPath = resolveDesignPath(a.design_path, a.project_path);
  if (!fs.existsSync(dPath)) return errResult(op, `Design not found: ${dPath}`, 'Check the design_path value.');
  const hit = locate(readYAML<DesignSpec>(dPath), a.layer_id ?? '');
  if (!hit) return errResult(op, `No layer "${a.layer_id}"`, 'manage_design {op:"inspect"} lists the ids.');
  const l = hit.layer as Node & { content?: { type?: string; spans?: RichTextSpan[]; value?: string }; style?: TextStyle };
  const spans = l.content?.type === 'rich' ? l.content.spans ?? [] : typeof l.content?.value === 'string' ? [{ text: l.content.value }] : [];
  if (l.type !== 'text' || !spans.length) return errResult(op, `"${a.layer_id}" is not a text layer with text`, 'Measure a text layer, or pass text + font + size.');
  const style = l.style ?? {};
  const projectDir = a.project_path ?? path.dirname(path.dirname(dPath));
  const exact = { all: true };
  const measure = exactMeasurer(fontDirs(projectDir), exact);
  const width = typeof l.width === 'number' ? l.width : undefined;
  const { layout, lines } = measureLines(spans, style, width, measure);
  const fs0 = layout.fontSize, lx = l.x ?? 0, ly = l.y ?? 0;
  const align = style.text_align ?? style.align;
  /** Stored box of [x0, x1) on a line → its drawn corners and bounds. */
  const drawn = (line: LineOut, x0: number, x1: number): { box: Box; corners: { x: number; y: number }[] } => {
    const room = width === undefined ? 0 : width - line.indent;
    const off = line.indent + (width === undefined ? 0 : align === 'center' ? (room - line.width) / 2 : align === 'right' ? room - line.width : 0);
    const stored = { x: lx + off + x0, y: ly + line.baseline - fs0 * 0.8, w: x1 - x0, h: fs0 };
    const corners = canvasCorners(stored, hit.layer, hit.ancestors);
    return { box: roundBox(boundsOf(corners)), corners: corners.map(roundPt) };
  };
  const out = lines.map(line => ({ ...line, drawn: drawn(line, 0, line.width).box }));
  const found = a.find ? findPhrase(a.find, layout, spans, style, measure, lines, drawn) : undefined;
  const rot = totalRotation(hit.layer, hit.ancestors);
  return okResult(op, {
    layer_id: a.layer_id, ...(hit.page_id ? { page_id: hit.page_id } : {}), rotation: r1(rot),
    lines: out, line_count: lines.length, exact: exact.all,
    ...(found ? { find: a.find, matches: found } : {}),
    progress: [pOk(`Measured "${a.layer_id}"`, `${lines.length} line(s)${found ? `, "${a.find}" ×${found.length}` : ''}`)],
    note: 'drawn = the line\'s (or match\'s) box on the CANVAS after every rotation above the layer — aim arrows and circles drawn outside the rotated group at these. Ink box: baseline − 0.8·size, one size tall.',
  });
}

/** Every occurrence of `phrase`, by line, with its stored x-range measured exactly and its drawn box. */
function findPhrase(
  phrase: string, layout: RichLayout, spans: RichTextSpan[], style: TextStyle, measure: RichMeasure, lines: LineOut[],
  drawn: (line: LineOut, x0: number, x1: number) => { box: Box; corners: { x: number; y: number }[] },
): { line: number; box: Box; corners: { x: number; y: number }[] }[] {
  const res: { line: number; box: Box; corners: { x: number; y: number }[] }[] = [];
  layout.lines.forEach((l, i) => {
    const line = lines[i];
    if (!line) return;
    const xs = runXs(l.segments, spans, style, measure);
    // x at character index k of the line's joined text.
    const xAt = (k: number): number => {
      let start = 0;
      for (let j = 0; j < l.segments.length; j++) {
        const s = l.segments[j], at = xs[j];
        if (!s || !at) continue;
        if (k <= start + s.text.length) return at.x0 + measure(s.text.slice(0, k - start), spans[s.span] ?? { text: '' }, style);
        start += s.text.length;
      }
      return xs[xs.length - 1]?.x1 ?? 0;
    };
    for (let k = line.text.indexOf(phrase); k >= 0; k = line.text.indexOf(phrase, k + 1)) {
      res.push({ line: i, ...drawn(line, xAt(k), xAt(k + phrase.length)) });
    }
  });
  return res;
}
