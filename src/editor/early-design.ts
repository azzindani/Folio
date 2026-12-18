/**
 * The design request index.html starts before the app's code has loaded.
 *
 * Opening `?file=` used to wait for every module, then the app's boot, before
 * asking the server for the design — about 1.5 s of an idle network on a
 * phone. The inline script in index.html fetches it at once; the app takes
 * that response here, exactly once, when it asks for the same URL.
 */

interface EarlyDesign { url: string; res: Promise<Response> }

/** The early response for `url`, or null (none started, another URL, or already taken). */
export function takeEarlyDesign(url: string): Promise<Response> | null {
  const w = globalThis as { __folioEarlyDesign?: EarlyDesign };
  const early = w.__folioEarlyDesign;
  if (!early || early.url !== url) return null;
  delete w.__folioEarlyDesign;
  return early.res;
}

/**
 * Remove the instant preview: the design's cached Library thumbnail, which the
 * inline script in index.html shows on a phone while the app boots. Called on
 * the canvas's first draw (same frame, so it never flashes) and when the open fails.
 */
export function dropInstantPreview(): void {
  if (typeof document === 'undefined') return;
  const block = document.getElementById('folio-instant');
  if (!block) return;
  // Its @font-face rules stay: the canvas draws the same text with the same faces,
  // already loaded. Removed with the block, the text fell back and was laid out
  // again when the app's own faces arrived (font-loader skips faces already here).
  const style = block.querySelector('style');
  if (style) document.head.appendChild(style);
  block.remove();
}
