// Folio schema — the static table layer. Split from layers.ts, which re-exports
// it through the Layer union.
import type { BaseLayer } from './layers';
import type { TextStyle } from './primitives';

/** One cell's own look, keyed in `cells` by A1 address ("B3": column B, row 3 of `rows`). */
export interface TableCellStyle {
  fill?: string;
  color?: string;
  bold?: boolean;
  italic?: boolean;
  /** Strike the value through (a crossed-out candidate). */
  strike?: boolean;
}

/**
 * A grid of values drawn as plain SVG — rules, fills and one line of text per
 * cell — so it renders the same in resvg, the browser and the PDF. Rows share
 * the height evenly; columns take `columns` as relative widths.
 * Interactive, data-bound tables are `interactive_table` (reports).
 */
export interface TableLayer extends BaseLayer {
  type: 'table';
  /** Cell values, row by row. With `header` (default true) the first row is the header. */
  rows: (string | number | null)[][];
  header?: boolean;
  /** Relative column widths ([2,1,1] = half, quarter, quarter). Default equal. */
  columns?: number[];
  /** Per-column alignment. Default: left, numbers right. */
  align?: ('left' | 'center' | 'right')[];
  /** Spreadsheet chrome: a column-letter strip (A, B, C…) and a row-number gutter. */
  sheet?: boolean;
  /** Font for the cells (font_family, font_size, font_weight, color). */
  style?: TextStyle;
  /** Cell paper. Default none. */
  fill?: string;
  header_fill?: string;
  header_color?: string;
  /** Rule colour. Default a 15% ink. */
  grid?: string;
  /** Every other body row. */
  zebra?: string;
  /** Inner cell padding px. Default 0.6 × font size. */
  pad?: number;
  cells?: Record<string, TableCellStyle>;
}
