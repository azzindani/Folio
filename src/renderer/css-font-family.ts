// A font-family value a BROWSER accepts as written.
//
// An SVG font-family attribute is parsed as CSS. An unquoted family name must be
// a run of CSS identifiers, and an identifier cannot start with a digit, so
// `Source Serif 4` is an invalid declaration: Chromium drops it and sets the
// text in Times New Roman, while resvg reads it fine. The editor and every
// browser-based export showed a serif page in the wrong face. Each family that
// is not already a valid bare name is quoted here; valid names, generics and
// quoted names pass through untouched, so existing output does not move.

const IDENT = /^-?[A-Za-z_ -￿][\w -￿-]*$/;

function quoteOne(raw: string): string {
  const fam = raw.trim();
  if (!fam || /^['"]/.test(fam)) return fam;
  if (fam.split(/\s+/).every(t => IDENT.test(t))) return fam;
  return `'${fam.replace(/'/g, "\\'")}'`;
}

/** `Source Serif 4, serif` → `'Source Serif 4', serif`; valid stacks are returned unchanged. */
export function cssFontFamily(stack: string): string {
  const parts = stack.split(',');
  const quoted = parts.map(quoteOne);
  return quoted.some((q, i) => q !== (parts[i] ?? '').trim()) ? quoted.filter(Boolean).join(', ') : stack;
}
