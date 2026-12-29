#!/usr/bin/env node
// Convert Open Design (nexu-io, Apache-2.0) `design-systems/<brand>/DESIGN.md`
// brand contracts → Folio ThemeSpec objects (incl. the A3 atmosphere/type_ladder/
// section_rhythm fields). Emits src/themes/brand-pack.ts (committed output).
//
// These describe THIRD-PARTY brands (Apple, Stripe, …); treat as derived
// "inspired-by" analysis, not licensed brand assets — names carry "(inspired)".
//
// Usage: OD_DIR=/tmp/open-design/design-systems node scripts/import-design-systems.mjs
import fs from 'fs';
import path from 'path';

const OD = process.env.OD_DIR || '/tmp/open-design/design-systems';
const OUT = path.join(process.cwd(), 'src/themes/brand-pack.ts');

// Curated, distinctive, bundled-font-friendly subset (slug → output id).
const BRANDS = {
  apple: 'apple', 'linear-app': 'linear', notion: 'notion', stripe: 'stripe',
  vercel: 'vercel', airbnb: 'airbnb', spotify: 'spotify', github: 'github',
  figma: 'figma', slack: 'slack', nike: 'nike', mono: 'mono',
};

// Folio bundles only a few raster fonts; substitute so themes render in export.
const SERIF = /serif|playfair|georgia|times|garamond|freight|tiempo|canela|sohne.*serif/i;
const subFamily = (raw, role) => {
  const f = String(raw || '');
  if (SERIF.test(f)) return role === 'heading' ? 'Playfair Display' : 'Source Serif 4';
  return role === 'heading' ? 'Space Grotesk' : 'Inter';
};

// Authentic overrides where a brand's accent is multi-color or sits in a
// subsection the heuristic doesn't reach (so primary != text).
const OVERRIDE = {
  figma: { primary: '#0D99FF', secondary: '#A259FF' },
  slack: { primary: '#4A154B', secondary: '#36C5F0' },
  mono: { primary: '#37F712' },
  notion: { text: '#191919' },
  airbnb: { text_muted: '#717171', secondary: '#222222' },
};

const SHARP = new Set(['mono', 'brutalism', 'retro', 'swiss']);
const SHARED_SPACING = { unit: 8, scale: [0, 4, 8, 16, 24, 32, 48, 64, 80, 96, 128] };
const ROUND_RADII = { sm: 4, md: 8, lg: 16, xl: 24, full: 9999 };
const SHARP_RADII = { sm: 0, md: 0, lg: 0, xl: 0, full: 9999 };
const FLAT_EFFECTS = { shadow_card: '0 2px 12px rgba(0,0,0,0.10)', shadow_glow: '0 0 0 rgba(0,0,0,0)', blur_glass: 8 };

const firstHex = (s) => { const m = String(s).match(/#([0-9a-fA-F]{6})/); return m ? '#' + m[1].toUpperCase() : null; };
const lum = (hex) => {
  const r = parseInt(hex.slice(1, 3), 16) / 255, g = parseInt(hex.slice(3, 5), 16) / 255, b = parseInt(hex.slice(5, 7), 16) / 255;
  const f = (c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
  return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
};
const sat = (hex) => {
  const r = parseInt(hex.slice(1, 3), 16) / 255, g = parseInt(hex.slice(3, 5), 16) / 255, b = parseInt(hex.slice(5, 7), 16) / 255;
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b); const l = (mx + mn) / 2;
  if (mx === mn) return 0; const d = mx - mn; return l > 0.5 ? d / (2 - mx - mn) : d / (mx + mn);
};
const contrast = (a, b) => { const la = lum(a), lb = lum(b); return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05); };

function section(md, n) {
  const re = new RegExp(`##\\s*${n}\\.[\\s\\S]*?(?=\\n##\\s*\\d+\\.|$)`);
  const m = md.match(re); return m ? m[0] : '';
}

function parseColors(md) {
  const sec = section(md, 2);
  const out = [];
  for (const line of sec.split('\n')) {
    const m = line.match(/^\s*-\s+\*\*(.+?)\*\*\s*\((.+?)\)\s*:?\s*(.*)$/);
    if (!m) continue;
    const hex = firstHex(m[2]); if (!hex) continue;
    out.push({ name: m[1].trim(), hex, desc: (m[3] || '').toLowerCase() });
  }
  return out;
}

function pick(colors, re, exclude = []) {
  return colors.find(c => re.test(c.desc) && !exclude.includes(c.hex));
}

function mapRoles(colors, slug) {
  const used = [];
  const take = (c) => { if (c) used.push(c.hex); return c ? c.hex : null; };
  let primary = take(pick(colors, /primary (brand|cta)|\bcta\b|interactive (accent|highlight)|primary link|brand color|accent fill/));
  if (!primary) primary = take([...colors].filter(c => sat(c.hex) > 0.35).sort((a, b) => sat(b.hex) - sat(a.hex))[0]);
  let secondary = take(pick(colors, /secondary (brand|color)|\bsecondary\b/, used));
  if (!secondary) secondary = take([...colors].filter(c => sat(c.hex) > 0.3 && !used.includes(c.hex)).sort((a, b) => sat(b.hex) - sat(a.hex))[0]);
  let text = take(pick(colors, /primary text|headings?|body copy|heading color|primary heading/, used));
  let background = take(pick(colors, /page background|page bg|main (light )?surface|canvas/, used));
  if (!background) background = take(pick(colors, /background/, used));
  let surface = take(pick(colors, /card (surface|fill)|surface tint|section (alternation|surface)|elevated/, [...used]));
  let muted = take(pick(colors, /secondary text|muted|description|placeholder|caption|tertiary/, used));
  let border = take(pick(colors, /border|divider|outline|hairline/, used));

  // Fallbacks + contrast guards so no theme ships broken.
  const darks = colors.map(c => c.hex).sort((a, b) => lum(a) - lum(b));
  const lights = [...darks].reverse();
  if (!text) text = darks[0] || '#111111';
  if (!background) background = lights[0] || '#FFFFFF';
  if (contrast(text, background) < 3) { background = lum(text) > 0.5 ? '#111111' : '#FFFFFF'; }
  // A surface is a subtle TINT of the background, never its opposite (brands that
  // also ship dark-mode colors leak a near-black "card" here on a light theme).
  if (!surface || contrast(surface, background) > 1.7) surface = lum(background) > 0.5 ? darken(background, 0.05) : lighten(background, 0.07);
  // Muted text must stay READABLE on the background (a too-light border-gray here
  // would vanish); keep it between text and bg with real contrast.
  if (!muted || contrast(muted, background) < 2.6) muted = mix(text, background, 0.42);
  if (!border) border = lum(background) > 0.5 ? darken(background, 0.12) : lighten(background, 0.14);
  if (!primary) primary = text;
  if (!secondary) secondary = primary;
  return { background, surface, primary, secondary, text, text_muted: muted, border };
}

const clamp = (n) => Math.max(0, Math.min(255, Math.round(n)));
const toHex = (r, g, b) => '#' + [r, g, b].map(x => clamp(x).toString(16).padStart(2, '0')).join('').toUpperCase();
const parse = (h) => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];
function mix(a, b, t) { const [r1, g1, b1] = parse(a), [r2, g2, b2] = parse(b); return toHex(r1 + (r2 - r1) * t, g1 + (g2 - g1) * t, b1 + (b2 - b1) * t); }
const darken = (h, t) => mix(h, '#000000', t);
const lighten = (h, t) => mix(h, '#FFFFFF', t);

function parseFamilies(md) {
  const sec = section(md, 3);
  const prim = sec.match(/\*\*(?:Primary|Display(?: Family)?)\*\*[:\s]*`([^`,]+)`/i);
  const mono = sec.match(/\*\*Mono(?:space)?\*\*[:\s]*`([^`,]+)`/i);
  return {
    heading: subFamily(prim ? prim[1] : '', 'heading'),
    body: subFamily(prim ? prim[1] : '', 'body'),
    mono: mono ? 'IBM Plex Mono' : 'IBM Plex Mono',
  };
}

function parseLadder(md) {
  const sec = section(md, 3);
  const rows = [];
  for (const line of sec.split('\n')) {
    if (!line.trim().startsWith('|')) continue;
    const cells = line.split('|').map(c => c.trim()).filter(Boolean);
    if (cells.length < 3) continue;
    if (/^role$/i.test(cells[0]) || /^[-:\s]+$/.test(cells[0])) continue;
    const sizeCell = cells.find(c => /\d+\s*px/.test(c));
    if (!sizeCell) continue;
    const size = parseInt(sizeCell.match(/(\d+)\s*px/)[1], 10);
    const weight = (cells.find(c => /^\d{3}$/.test(c)) || '').match(/\d{3}/);
    const lh = (cells.find(c => /^\d\.\d/.test(c)) || '').match(/\d\.\d+/);
    const track = (cells.find(c => /-?\d+(\.\d+)?\s*px/.test(c) && c !== sizeCell && /-|0\./.test(c)) || '').match(/-?\d+(\.\d+)?/);
    const notes = cells[cells.length - 1];
    const role = cells[0].replace(/\*/g, '');
    if (!/^[A-Za-z]/.test(role)) continue;
    rows.push({
      role, size,
      ...(weight ? { weight: parseInt(weight[0], 10) } : {}),
      ...(lh ? { line_height: parseFloat(lh[0]) } : {}),
      ...(track && parseFloat(track[0]) !== size ? { tracking: parseFloat(track[0]) } : {}),
      ...(notes && notes !== role && !/px|^\d/.test(notes) ? { notes: notes.slice(0, 60) } : {}),
    });
    if (rows.length >= 6) break;
  }
  return rows;
}

function scaleFromLadder(ladder) {
  const at = (i, d) => (ladder[i] ? { size: ladder[i].size, weight: ladder[i].weight || d.weight, line_height: ladder[i].line_height || d.line_height } : d);
  return {
    display: at(0, { size: 96, weight: 800, line_height: 1.0 }),
    h1: at(1, { size: 64, weight: 700, line_height: 1.1 }),
    h2: at(2, { size: 40, weight: 700, line_height: 1.2 }),
    h3: at(3, { size: 28, weight: 600, line_height: 1.3 }),
    body: { size: 18, weight: 400, line_height: 1.6 },
    caption: { size: 14, weight: 400, line_height: 1.5 },
    label: { size: 12, weight: 600, line_height: 1.0 },
  };
}

function clean(s) { return String(s || '').replace(/\s+/g, ' ').replace(/`/g, '').replace(/\*\*/g, '').trim(); }

function parseAtmosphere(md) {
  const sec = section(md, 1);
  const body = sec.replace(/##\s*1\.[^\n]*\n/, '');
  const para = body.split('\n\n').map(p => clean(p)).find(p => p.length > 40 && !p.startsWith('Key Characteristics') && !p.startsWith('-'));
  let txt = (para || '').split(/(?<=[.!?])\s+/).slice(0, 2).join(' ');
  return txt.slice(0, 320);
}

function parseRhythm(md) {
  const sec = section(md, 1);
  const bullets = sec.split('\n').filter(l => /^\s*-\s/.test(l)).map(l => clean(l.replace(/^\s*-\s*/, '')));
  const r = bullets.find(b => /rhythm|section|alternat|grid|cadence|block|chapter|whitespace|density/i.test(b));
  return (r || bullets[0] || '').slice(0, 200);
}

function brandName(md, slug) {
  const h1 = md.match(/^#\s+(.+)$/m);
  if (h1) { const n = h1[1].replace(/design system inspired by/i, '').replace(/design system/i, '').trim(); if (n) return n; }
  return slug.replace(/-app$/, '').replace(/(^|\s|-)\w/g, c => c.toUpperCase());
}

function buildTheme(slug, id, md) {
  const colors = parseColors(md);
  const ladder = parseLadder(md);
  return {
    _protocol: 'theme/v1',
    name: `${brandName(md, slug)} (inspired)`,
    version: '1.0.0',
    colors: { ...mapRoles(colors, slug), ...(OVERRIDE[id] || {}) },
    typography: { scale: scaleFromLadder(ladder), families: parseFamilies(md) },
    spacing: SHARED_SPACING,
    effects: FLAT_EFFECTS,
    radii: SHARP.has(slug) ? SHARP_RADII : ROUND_RADII,
    atmosphere: parseAtmosphere(md),
    type_ladder: ladder,
    section_rhythm: parseRhythm(md),
  };
}

const themes = {};
for (const [slug, id] of Object.entries(BRANDS)) {
  const file = path.join(OD, slug, 'DESIGN.md');
  if (!fs.existsSync(file)) { console.warn(`skip ${slug}: no DESIGN.md`); continue; }
  themes[id] = buildTheme(slug, id, fs.readFileSync(file, 'utf8'));
  const c = themes[id].colors;
  console.log(`${id.padEnd(8)} bg ${c.background} txt ${c.text} primary ${c.primary} · ${themes[id].type_ladder.length} ladder rows`);
}

// One theme per line keeps the generated file well under the 700-line max-lines
// budget (pretty-printing 12 full ThemeSpecs blows past it).
const body = Object.entries(themes).map(([id, t]) => `  ${JSON.stringify(id)}: ${JSON.stringify(t)},`).join('\n');
const header = `// AUTO-GENERATED by scripts/import-design-systems.mjs — do not edit by hand.
// "Inspired-by" brand themes derived from Open Design (nexu-io, Apache-2.0)
// design-systems/<brand>/DESIGN.md. They describe THIRD-PARTY brands as design
// analysis, not licensed brand assets. Folio-bundled fonts substituted so the
// themes render in resvg export. Re-run the importer to refresh.
import type { ThemeSpec } from '../schema/types';

export const BRAND_THEMES: Record<string, ThemeSpec> = {
${body}
};
`;
fs.writeFileSync(OUT, header);
console.log(`\nwrote ${OUT} — ${Object.keys(themes).length} themes`);
