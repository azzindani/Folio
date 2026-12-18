import { describe, it, expect } from 'vitest';
import { morphSvg } from './svg-morph';

const parse = (s: string): Element => {
  const host = document.createElement('div');
  host.innerHTML = s;
  return host.firstElementChild as Element;
};

describe('morphSvg', () => {
  const page = (x: number, extra = ''): string =>
    `<svg width="100" height="100"><defs><filter id="fx-a"></filter></defs><g data-layer-id="root"><rect data-layer-id="bg" width="100" height="100"/><rect data-layer-id="card" x="${x}" y="5" width="10" height="10"/><text data-layer-id="t">Hi</text></g>${extra}</svg>`;

  it('ends equal to the new render', () => {
    const live = parse(page(5)), next = parse(page(40, '<circle data-layer-id="c" r="3"/>'));
    const want = next.outerHTML;
    morphSvg(live, next);
    expect(live.outerHTML).toBe(want);
  });

  it('keeps every node that did not change — only the moved layer is new', () => {
    const live = parse(page(5));
    const bg = live.querySelector('[data-layer-id="bg"]'), text = live.querySelector('text'), group = live.querySelector('g');
    const n = morphSvg(live, parse(page(40)));
    expect(live.querySelector('[data-layer-id="bg"]')).toBe(bg);
    expect(live.querySelector('text')).toBe(text);
    expect(live.querySelector('g')).toBe(group);
    expect(live.querySelector('[data-layer-id="card"]')?.getAttribute('x')).toBe('40');
    expect(n).toBe(0); // the card patched in place: same tag, same layer
  });

  it('replaces a layer whose element kind changed, and drops removed ones', () => {
    const live = parse('<svg><rect data-layer-id="a"/><rect data-layer-id="b"/><rect data-layer-id="c"/></svg>');
    morphSvg(live, parse('<svg><circle data-layer-id="a"/><rect data-layer-id="b"/></svg>'));
    expect(live.innerHTML).toBe('<circle data-layer-id="a"></circle><rect data-layer-id="b"></rect>');
  });

  it('never merges into a foreignObject: changed content is replaced whole', () => {
    const live = parse('<svg><foreignObject data-layer-id="chart"><div>old chart</div></foreignObject></svg>');
    const fo = live.firstElementChild;
    morphSvg(live, parse('<svg><foreignObject data-layer-id="chart"><div>new</div></foreignObject></svg>'));
    expect(live.firstElementChild).not.toBe(fo);
    expect(live.textContent).toBe('new');
  });
});
