// The YAML parser on demand. js-yaml is ~78 KB and its parse the single largest
// JS cost of a phone's editor start — yet a design opened from the library
// arrives already parsed (server-design-json.ts), so nothing needs YAML until a
// save, a paste or another file. Every YAML path awaits this; the editor also
// loads it once the first design is on screen (app-panels.ts), so edits never wait.
export type Parser = typeof import('./parser');

let loading: Promise<Parser> | null = null;

export function loadParser(): Promise<Parser> {
  return (loading ??= import('./parser'));
}
