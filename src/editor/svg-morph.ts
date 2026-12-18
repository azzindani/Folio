/**
 * Patch a live SVG to match a freshly rendered one, keeping every node that
 * did not change.
 *
 * The canvas re-renders the page from the design on every state change and
 * used to swap the whole <svg>. Mid-drag that is once per finger move, and a
 * new tree makes the browser restyle, lay out and repaint the entire page —
 * every filter and shadow included — for a change to one layer (most of a
 * phone's drag stutter, profiled 2026-12-17). Equal subtrees are kept in
 * place; a changed layer is replaced; only same-tag, same-layer elements are
 * descended into. foreignObject content (charts hydrated after render) is
 * atomic: replaced whole, never merged.
 */

const key = (n: Element): string => `${n.nodeName}|${n.getAttribute('data-layer-id') ?? ''}|${n.getAttribute('id') ?? ''}`;

function syncAttributes(live: Element, next: Element): void {
  for (const a of [...live.attributes]) if (!next.hasAttribute(a.name)) live.removeAttribute(a.name);
  for (const a of [...next.attributes]) if (live.getAttribute(a.name) !== a.value) live.setAttribute(a.name, a.value);
}

/** Make `live` equal to `next` (which is consumed: its changed nodes move into `live`). Returns nodes replaced. */
export function morphSvg(live: Element, next: Element): number {
  syncAttributes(live, next);
  const a = [...live.childNodes], b = [...next.childNodes];
  let replaced = 0;
  for (let i = 0; i < b.length; i++) {
    const x = a[i], y = b[i];
    if (!y) continue;
    if (!x) { live.appendChild(y); replaced++; continue; }
    if (x.isEqualNode(y)) continue;
    if (x.nodeType === 1 && y.nodeType === 1 && key(x as Element) === key(y as Element) && x.nodeName !== 'foreignObject') {
      replaced += morphSvg(x as Element, y as Element);
      continue;
    }
    live.replaceChild(y, x);
    replaced++;
  }
  for (let i = b.length; i < a.length; i++) { a[i]?.parentNode?.removeChild(a[i] as Node); replaced++; }
  return replaced;
}
