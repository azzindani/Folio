import { describe, it, expect } from 'vitest';
import { layoutRichText, drawRichText } from './rich-text';
import { emMeasure } from '../utils/font-widths';

const style = { font_family: 'Instrument Serif', font_size: 30, line_height: 1.5 };
const SENTENCE = [
  { text: 'Personal Data means data relating to an ' },
  { text: 'identified or identifiable', highlight: '#F7D94C' },
  { text: ' individual, wherein an identifiable individual is a person who can be identified.' },
];

describe('layoutRichText', () => {
  it('wraps a styled paragraph inside its box', () => {
    const { lines } = layoutRichText(SENTENCE, style, 600);
    expect(lines.length).toBeGreaterThan(1);
    for (const l of lines) expect(l.width).toBeLessThanOrEqual(600);
  });

  it('keeps everything on one line with no width', () => {
    expect(layoutRichText(SENTENCE, style).lines).toHaveLength(1);
  });

  it('measures a run with its real face, so the marker fits the words', () => {
    const { lines } = layoutRichText(SENTENCE, style, 2000);
    const marked = lines[0]?.segments.find(s => s.span === 1);
    const real = (emMeasure('Instrument Serif', 400, 30) ?? (() => 0))('identified or identifiable') * 30;
    expect(marked?.width).toBeCloseTo(real, 5);
    expect(marked?.width).toBeLessThan('identified or identifiable'.length * 30 * 0.54); // the old guess was wider
  });

  it('honours an explicit line break and never ends a line on a space', () => {
    const { lines } = layoutRichText([{ text: 'one\ntwo three' }], style, 2000);
    expect(lines.map(l => l.segments.map(s => s.text).join(''))).toEqual(['one', 'two three']);
    const wrapped = layoutRichText([{ text: 'aaaa bbbb cccc' }], { ...style, font_family: 'IBM Plex Mono' }, 150);
    for (const l of wrapped.lines) expect(l.segments.map(s => s.text).join('')).not.toMatch(/ $/);
  });

  it('keeps a run of spaces as authored, so hand-aligned columns stay apart', () => {
    const mono = { ...style, font_family: 'IBM Plex Mono' };
    const [one] = layoutRichText([{ text: 'Month    Region' }], mono).lines;
    expect(one?.segments[0]?.text).toBe('Month    Region');
    const single = layoutRichText([{ text: 'Month Region' }], mono).lines[0]?.width ?? 0;
    expect((one?.width ?? 0) - single).toBeGreaterThan(30 * 0.5 * 2.5);
  });
});

describe('drawRichText', () => {
  const draw = (spans: Parameters<typeof drawRichText>[1], s = style, width = 600): SVGGElement => {
    const g = document.createElementNS('http://www.w3.org/2000/svg', 'g');
    drawRichText(g, spans, s, { x: 10, y: 20, width }, '#151412');
    return g;
  };

  it('draws one band per highlighted run, behind the words', () => {
    const g = draw(SENTENCE, style, 2000);
    const rects = g.querySelectorAll('rect');
    expect(rects).toHaveLength(1);
    expect(rects[0]?.getAttribute('fill')).toBe('#F7D94C');
    expect(g.firstElementChild?.tagName.toLowerCase()).toBe('rect');
  });

  it('one <text> per line, a tspan per run carrying its own style', () => {
    const g = draw([{ text: 'I learned AI ' }, { text: 'on law.', italic: true, color: '#C4342A', weight: 700 }], style, 2000);
    expect(g.querySelectorAll('text')).toHaveLength(1);
    const runs = g.querySelectorAll('tspan');
    expect(runs).toHaveLength(2);
    expect(runs[1]?.getAttribute('font-style')).toBe('italic');
    expect(runs[1]?.getAttribute('fill')).toBe('#C4342A');
    expect(runs[1]?.getAttribute('font-weight')).toBe('700');
  });

  it('runs flow from the pinned line start, so a wider viewer font cannot collide words', () => {
    const g = draw([{ text: 'Learn on the ' }, { text: 'hardest', highlight: '#F7D94C' }, { text: ' first' }], style, 2000);
    expect(g.querySelector('text')?.getAttribute('x')).toBe('10');
    for (const t of Array.from(g.querySelectorAll('tspan'))) expect(t.getAttribute('x')).toBeNull();
    expect(g.querySelector('text')?.getAttribute('style')).toContain('white-space:pre');
  });

  it('underlines a whole layer (text_decoration) or one run (underline:true)', () => {
    const whole = draw([{ text: 'github.com/x' }], { ...style, text_decoration: 'underline' } as never, 2000);
    expect(whole.querySelector('text')?.getAttribute('text-decoration')).toBe('underline');
    const run = draw([{ text: 'see ' }, { text: 'the repo', underline: true }], style, 2000);
    expect(run.querySelector('text')?.getAttribute('text-decoration')).toBeNull();
    expect(run.querySelectorAll('tspan')[1]?.getAttribute('text-decoration')).toBe('underline');
  });

  it('centre alignment offsets each line by its own slack', () => {
    const g = draw([{ text: 'short' }], { ...style, align: 'center' } as never, 600);
    const x = Number(g.querySelector('text')?.getAttribute('x'));
    expect(x).toBeGreaterThan(10 + 200);
  });
});

describe('paragraph craft — hang, tabs, paragraph spacing, marker', () => {
  const law = { ...style, font_family: 'Source Serif 4', font_size: 21, line_height: 1.5, hang: 30 };
  const clause = 'a.\tthat the protection of personal data is a human right, especially personal protection, it is necessary to provide a legal basis';

  it('a tab on the first line jumps to the hang; wrapped lines start at the hang', () => {
    const { lines } = layoutRichText([{ text: clause }], law, 500);
    expect(lines.length).toBeGreaterThan(1);
    expect(lines[0]?.indent).toBe(0);
    expect(lines[0]?.segments[1]?.x).toBe(30);
    expect(lines[0]?.segments[1]?.pin).toBe(true);
    for (const l of lines.slice(1)) { expect(l.indent).toBe(30); expect(l.width).toBeLessThanOrEqual(470); }
  });

  it('a new paragraph starts back at the margin, after its gap', () => {
    const { lines, lineH } = layoutRichText([{ text: 'a.\tone\nb.\ttwo' }], { ...law, paragraph_spacing: 8 }, 500);
    expect(lines[1]?.indent).toBe(0);
    expect(lines[1]?.top).toBeCloseTo(lineH + 8, 6);
  });

  it('keeps authored leading spaces on a first line', () => {
    const mono = { ...style, font_family: 'IBM Plex Mono' };
    expect(layoutRichText([{ text: '    A' }], mono).lines[0]?.segments[0]?.text).toBe('    A');
  });

  it('draws the run after a tab at the tab stop', () => {
    const g = document.createElementNS('http://www.w3.org/2000/svg', 'g');
    drawRichText(g, [{ text: 'a.\tthat' }], law, { x: 100, y: 0, width: 500 }, '#000');
    const runs = g.querySelectorAll('tspan');
    expect(runs[0]?.getAttribute('x')).toBeNull();
    expect(runs[1]?.getAttribute('x')).toBe('130');
  });

  it('highlight_style "marker" draws a multiplied ragged stroke on the lower words, the same every time', () => {
    const one = (): Element | null => {
      const g = document.createElementNS('http://www.w3.org/2000/svg', 'g');
      drawRichText(g, [{ text: 'on ' }, { text: 'law.', highlight: '#F7D94C' }], { ...style, highlight_style: 'marker' } as never, { x: 0, y: 0, width: 900 }, '#000');
      return g.firstElementChild;
    };
    const a = one(), b = one();
    expect(a?.tagName.toLowerCase()).toBe('path');
    expect(a?.getAttribute('style')).toContain('multiply');
    expect(a?.getAttribute('d')).toBe(b?.getAttribute('d'));
  });
});
