import { describe, it, expect } from 'vitest';
import { expandEffects, toShadows, shorthandTextContent } from './shorthand-fields';
import { expandShorthand } from './shorthand-expand';
import { diagnoseShorthandKeys } from './shorthand-diagnose';

describe('expandEffects — effects survive the shorthand door', () => {
  it('reads effects.shadows, blend_mode and grain as written', () => {
    const fx = expandEffects({ effects: { shadows: [{ x: 0, y: 14, blur: 28, color: 'rgba(40,30,10,0.16)' }], blend_mode: 'multiply', grain: 0.4 } });
    expect(fx).toEqual({ shadows: [{ x: 0, y: 14, blur: 28, color: 'rgba(40,30,10,0.16)' }], blend_mode: 'multiply', grain: 0.4 });
  });

  it('accepts the spellings models reach for: shadow, drop_shadow, top-level aliases', () => {
    expect(expandEffects({ effects: { shadow: { dx: 2, dy: 4, blur: 8, color: '#000' } } })?.shadows).toEqual([{ x: 2, y: 4, blur: 8, color: '#000' }]);
    expect(expandEffects({ effects: { drop_shadow: { x: 1, y: 1, blur: 2, color: '#111' } } })?.shadows).toHaveLength(1);
    expect(expandEffects({ shadow: { x: 0, y: 6, blur: 12, color: '#222' }, blend: 'multiply', grain: 2 })).toEqual({
      shadows: [{ x: 0, y: 6, blur: 12, color: '#222' }], blend_mode: 'multiply', grain: 1,
    });
  });

  it('parses a CSS box-shadow list, commas inside rgba() included', () => {
    expect(toShadows('0 1px 2px rgba(0,0,0,.1), 0 14px 28px rgba(40,30,10,.16)')).toEqual([
      { x: 0, y: 1, blur: 2, color: 'rgba(0,0,0,.1)' },
      { x: 0, y: 14, blur: 28, color: 'rgba(40,30,10,.16)' },
    ]);
    expect(toShadows('inset 0 2px 4px #000')).toEqual([]);
  });

  it('asks for nothing → undefined, so plain layers stay plain', () => {
    expect(expandEffects({ fill: '#fff' })).toBeUndefined();
  });

  it('lands on rect, text and path layers alike', () => {
    const fx = { effects: { shadows: [{ x: 0, y: 4, blur: 8, color: '#000' }] } };
    for (const sh of [
      { id: 'r', type: 'rect', pos: [0, 0, 10, 10], fill: '#fff', ...fx },
      { id: 't', type: 'text', pos: [0, 0, 100, 20], text: 'hi', ...fx },
      { id: 'p', type: 'path', d: 'M0 0 L10 10', ...fx },
    ]) {
      const layer = expandShorthand(sh as never) as unknown as { effects?: unknown };
      expect(layer.effects).toEqual({ shadows: [{ x: 0, y: 4, blur: 8, color: '#000' }] });
    }
  });
});

describe('shorthandTextContent — spans make rich text', () => {
  it('spans → rich content, with font read as font_family', () => {
    expect(shorthandTextContent({ spans: ['an ', { text: 'identified', highlight: '#F7D94C', font: 'Caveat' }] })).toEqual({
      type: 'rich', spans: [{ text: 'an ' }, { text: 'identified', highlight: '#F7D94C', font_family: 'Caveat' }],
    });
  });

  it('content:{type:"rich", spans} is read too (it used to arrive empty)', () => {
    const c = shorthandTextContent({ content: { type: 'rich', spans: [{ text: 'a' }, { text: 'b', italic: true }] } });
    expect(c).toEqual({ type: 'rich', spans: [{ text: 'a' }, { text: 'b', italic: true }] });
  });

  it('plain text unchanged; empty spans fall back to text', () => {
    expect(shorthandTextContent({ text: 'Hello' })).toEqual({ type: 'plain', value: 'Hello' });
    expect(shorthandTextContent({ spans: [{ text: '' }], text: 'x' })).toEqual({ type: 'plain', value: 'x' });
  });

  it('a text layer built from spans keeps them', () => {
    const layer = expandShorthand({ id: 't', type: 'text', pos: [0, 0, 600, 100], spans: [{ text: 'on ' }, { text: 'law.', italic: true }] } as never) as unknown as { content: unknown };
    expect(layer.content).toEqual({ type: 'rich', spans: [{ text: 'on ' }, { text: 'law.', italic: true }] });
  });
});

describe('drop notes — the reply names every field it ignored', () => {
  it('effects and spans are known fields, so they draw no note', () => {
    expect(diagnoseShorthandKeys([
      { id: 's', type: 'rect', pos: [0, 0, 10, 10], effects: { shadows: [] }, blend_mode: 'multiply', grain: 0.2 },
      { id: 't', type: 'text', pos: [0, 0, 10, 10], spans: [{ text: 'a' }] },
    ] as never)).toEqual([]);
  });

  it('a dropped field inside a group is reported with its path', () => {
    const notes = diagnoseShorthandKeys([
      { id: 'g', type: 'group', locked: true, layers: [{ id: 'sheet', type: 'rect', pos: [0, 0, 10, 10], glow: 4 }] },
    ] as never);
    expect(notes).toHaveLength(1);
    expect(notes[0]).toContain('layer "g/sheet"');
    expect(notes[0]).toContain('[glow]');
  });
});
