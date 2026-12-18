import { describe, it, expect, afterEach } from 'vitest';
import { takeEarlyDesign } from './early-design';

const w = globalThis as { __folioEarlyDesign?: { url: string; res: Promise<Response> } };

describe('takeEarlyDesign', () => {
  afterEach(() => { delete w.__folioEarlyDesign; });

  it('hands over the early response once, for the same URL only', () => {
    const res = Promise.resolve(new Response('a: 1'));
    w.__folioEarlyDesign = { url: '/__project_files/p/designs/x.design.yaml', res };
    expect(takeEarlyDesign('/__project_files/p/designs/other.design.yaml')).toBeNull();
    expect(takeEarlyDesign('/__project_files/p/designs/x.design.yaml')).toBe(res);
    expect(takeEarlyDesign('/__project_files/p/designs/x.design.yaml')).toBeNull();
  });

  it('is null when nothing was started', () => {
    expect(takeEarlyDesign('/anything')).toBeNull();
  });
});

describe('dropInstantPreview', () => {
  it('removes the pre-render but keeps its @font-face rules in <head>', async () => {
    const { dropInstantPreview } = await import('./early-design');
    document.body.insertAdjacentHTML('beforeend', '<div id="folio-instant"><style>@font-face{font-family:"X";src:url("/x.ttf")}</style><svg></svg></div>');
    dropInstantPreview();
    expect(document.getElementById('folio-instant')).toBeNull();
    expect(document.head.querySelector('style')?.textContent).toContain('@font-face');
  });
});
