/**
 * Runtime Google Fonts loader for type-pack families.
 *
 * The static <link> in index.html only covers the families used by the
 * 14 built-in themes. Type-packs declare many more (Cormorant, Limelight,
 * Stardos Stencil, Press Start 2P, …); preloading all of them at boot
 * would bloat the network waterfall before the user even opens the
 * catalog. Instead we inject one extra <link> on first catalog open with
 * exactly the families the index reports — same hashing, same caching.
 */

let injected = false;

/**
 * Returns a Google Fonts URL for the given family list, or null when the
 * list is empty / no fresh families were added.
 */
function buildHref(families: string[]): string | null {
  if (families.length === 0) return null;
  // De-dup and stable-sort so the URL is cacheable across reloads.
  const dedup = [...new Set(families.map(f => f.trim()).filter(Boolean))].sort();
  if (dedup.length === 0) return null;
  // Weights — generous enough for headings + body without bloating the
  // download. Mono fonts get 400/700 only; display/script fonts use the
  // default single weight implied by family-only syntax.
  const families_encoded = dedup
    .map(name => `family=${name.replace(/ /g, '+')}:wght@400;500;700;800`)
    .join('&');
  return `https://fonts.googleapis.com/css2?${families_encoded}&display=swap`;
}

/**
 * Inject the runtime stylesheet exactly once per session. Subsequent
 * calls are no-ops so this is safe to call from every catalog-open path.
 */
export function ensureTypePackFonts(families: string[]): void {
  if (injected) return;
  if (typeof document === 'undefined') return;
  const href = buildHref(families);
  if (!href) return;
  const link = document.createElement('link');
  link.rel = 'stylesheet';
  link.href = href;
  link.setAttribute('data-folio-fonts', 'type-packs');
  document.head.appendChild(link);
  injected = true;
}

// ── Design fonts ──────────────────────────────────────────────
// The type-pack loader above only covers families a THEME declares. A design's
// layers can name any family (a mood picks e.g. Orbitron / Bricolage Grotesque),
// which would fall back to a generic in the live editor while rendering correctly
// in raster export (those are bundled for resvg). Load a design's own families on
// open so the editor matches the export. Accumulates across designs (unlike the
// one-shot type-pack guard) and injects ONE link PER family so a single bogus
// name (a model hallucination) can't 400 the whole batch.
const loadedDesignFamilies = new Set<string>();
const GENERIC_FONT = new Set([
  'sans-serif', 'serif', 'monospace', 'system-ui', 'ui-monospace', 'ui-sans-serif',
  'ui-serif', 'cursive', 'fantasy', 'inherit', 'dejavu sans',
]);

// A family the export bundles is registered from the very files resvg draws with
// (/__fonts, editor/server-fonts.ts): Google's cut of the same name can differ —
// web Source Serif 4 runs wider, and pinned runs collided only in the editor.
interface BundledFace { family: string; weight: number; style: 'normal' | 'italic'; file: string }
let bundleIndex: Promise<Map<string, BundledFace[]>> | null = null;

function bundledFaces(): Promise<Map<string, BundledFace[]>> {
  bundleIndex ??= import('../utils/font-name').then(({ squashFamily }) =>
    fetch('/__fonts/index.json', { credentials: 'same-origin' })
      .then(r => (r.ok ? (r.json() as Promise<BundledFace[]>) : []))
      .then(list => {
        const by = new Map<string, BundledFace[]>();
        for (const f of list) { const k = squashFamily(f.family); by.set(k, [...(by.get(k) ?? []), f]); }
        return by;
      }))
    .catch(() => new Map<string, BundledFace[]>());
  return bundleIndex;
}

/**
 * True when the document already has this face — e.g. declared by the server's
 * pre-render (editor/server-prerender-fonts.ts) at the same URL. A second copy
 * is not free: once it loads, every run of text in that family is laid out again.
 */
function hasFace(family: string, weight: string, style: string): boolean {
  if (typeof document === 'undefined' || !('fonts' in document)) return false;
  const fam = family.toLowerCase().replace(/^["']|["']$/g, '');
  const set = (document as unknown as { fonts: Partial<Iterable<FontFace>> }).fonts;
  if (typeof set[Symbol.iterator] !== 'function') return false;
  for (const f of set as Iterable<FontFace>) {
    if (f.family.toLowerCase().replace(/^["']|["']$/g, '') === fam && String(f.weight) === weight && f.style === style) return true;
  }
  return false;
}

function registerBundled(fam: string, faces: BundledFace[]): void {
  for (const f of faces) {
    if (hasFace(fam, String(f.weight), f.style)) continue;
    try {
      // Added unloaded: the browser fetches a face only when text on the canvas uses it,
      // so a family with seven weights costs the one or two the design draws.
      const face = new FontFace(fam, `url("/__fonts/${encodeURIComponent(f.file)}")`, { weight: String(f.weight), style: f.style, display: 'swap' });
      (document as unknown as { fonts: FontFaceSet }).fonts.add(face);
    } catch { /* FontFace unavailable — the Google link below never ran, the generic fallback shows */ }
  }
}

/** Every family a design names: style, rich-text runs, every group and page. */
export function designFontFamilies(spec: { layers?: unknown[]; pages?: { layers?: unknown[] }[] }): string[] {
  const out = new Set<string>();
  const walk = (layers: unknown[] | undefined): void => {
    for (const raw of layers ?? []) {
      const l = raw as { style?: { font_family?: unknown }; font_family?: unknown; content?: { spans?: { font_family?: unknown }[] }; layers?: unknown[] };
      for (const fam of [l.style?.font_family, l.font_family, ...(l.content?.spans ?? []).map(s => s.font_family)]) if (typeof fam === 'string') out.add(fam);
      if (Array.isArray(l.layers)) walk(l.layers);
    }
  };
  walk(spec.layers);
  for (const p of spec.pages ?? []) walk(p.layers);
  return [...out];
}

export function ensureDesignFonts(families: string[]): void {
  if (typeof document === 'undefined') return;
  for (const raw of families) {
    const fam = (raw ?? '').split(',')[0]?.trim().replace(/^['"]|['"]$/g, '') ?? '';
    const key = fam.toLowerCase();
    // $heading/$body/$mono are theme tokens (loaded via type-packs/static link).
    if (!fam || fam.startsWith('$') || GENERIC_FONT.has(key) || loadedDesignFamilies.has(key)) continue;
    loadedDesignFamilies.add(key);
    void bundledFaces().then(async by => {
      const { squashFamily } = await import('../utils/font-name');
      const faces = by.get(squashFamily(fam));
      if (faces?.length) registerBundled(fam, faces); else googleLink(fam);
    });
  }
}

/** A family the bundle lacks: Google's, one link per family so one bogus name can't 400 the batch. */
function googleLink(fam: string): void {
  const link = document.createElement('link');
  link.rel = 'stylesheet';
  link.href = `https://fonts.googleapis.com/css2?family=${fam.replace(/ /g, '+')}:wght@400;500;700;800&display=swap`;
  link.setAttribute('data-folio-fonts', 'design');
  document.head.appendChild(link);
}

// ── Project fonts (WP-1.6) ────────────────────────────────────
// TTF/OTF the operator uploaded to <project>/assets/fonts. These aren't on
// Google Fonts, so the <link> path above can't reach them — register each with
// the FontFace API pointed at the authed project-files mount, so the editor
// renders the operator's own typeface (matching resvg raster + vector PDF,
// which read the same files server-side). Idempotent per family+weight; a fetch
// failure on one file leaves the rest intact.
const loadedProjectFonts = new Set<string>();

/** Font asset rows (path under assets/fonts) + a resolver to their fetch URL. */
export function loadProjectFonts(
  fonts: Array<{ path: string; sha256?: string }>,
  urlFor: (path: string) => string,
): void {
  if (typeof document === 'undefined' || !('fonts' in document)) return;
  void import('../utils/font-name').then(({ fontFamilyFromFilename, fontWeightFromFilename, fontStyleFromFilename, isFontFile }) => {
    for (const f of fonts) {
      const file = f.path.split('/').pop() ?? '';
      if (!isFontFile(file)) continue;
      const family = fontFamilyFromFilename(file);
      const weight = fontWeightFromFilename(file);
      // The italic file is its own face: registered without a style it REPLACED the
      // upright one, and a whole headline drew italic in the editor.
      const style = fontStyleFromFilename(file);
      if (!family) continue;
      const key = `${family}::${weight}::${style}`;
      if (loadedProjectFonts.has(key) || hasFace(family, String(weight), style)) continue;
      loadedProjectFonts.add(key);
      try {
        // Added, not loaded: the browser fetches a face the first time text uses
        // it. Loading every face up front downloaded the project's whole font
        // shelf on each open (21 files, 912 KB for brand-posts). The content
        // hash in the URL lets the server mark it immutable (server-file-cache).
        const url = urlFor(f.path), v = f.sha256 ? `${url.includes('?') ? '&' : '?'}v=${f.sha256.slice(0, 16)}` : '';
        const face = new FontFace(family, `url("${url}${v}")`, { weight, style, display: 'swap' });
        (document as unknown as { fonts: FontFaceSet }).fonts.add(face);
      } catch { loadedProjectFonts.delete(key); }
    }
  }).catch(() => { /* module load failed — leave editor on fallback fonts */ });
}

/** Test hook — reset the injection guard so a re-mount can re-inject. */
export function _resetFontLoader(): void {
  injected = false;
  loadedDesignFamilies.clear();
  loadedProjectFonts.clear();
  bundleIndex = null;
  document.head.querySelectorAll('[data-folio-fonts="type-packs"],[data-folio-fonts="design"]').forEach(el => el.remove());
}
