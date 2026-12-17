/**
 * One request for a project's asset listing, shared by every caller.
 *
 * The font loader, the docked asset picker and the clip track each fetched
 * GET …/<project>/__assets on their own, so opening a design downloaded the
 * same ~500 KB listing two or three times (measured 2026-12-17). Callers asking
 * while a request is in flight, or within SHARE_MS of its answer, get the same
 * parsed body. `fresh` (after an upload, move or delete) forces a new request.
 */

const SHARE_MS = 3000;

interface Entry { at: number; body: Promise<Record<string, unknown> | null> }
const shared = new Map<string, Entry>();

/** Parsed listing JSON, or null when it cannot be listed (offline, unauthorised, missing project). */
export function fetchAssetListing(project: string, headers: HeadersInit, fresh = false): Promise<Record<string, unknown> | null> {
  const url = `/__project_files/${encodeURIComponent(project)}/__assets`;
  const hit = shared.get(url);
  if (!fresh && hit && Date.now() - hit.at < SHARE_MS) return hit.body;
  const body = fetch(url, { credentials: 'include', headers })
    .then(r => (r.ok ? r.json() as Promise<Record<string, unknown>> : null))
    .catch(() => null)
    .then(j => {
      const e = shared.get(url);
      if (e && e.body === body) e.at = Date.now(); // share window counts from the answer
      return j;
    });
  shared.set(url, { at: Date.now(), body });
  return body;
}

/** Forget every shared listing (after a write to the asset store). */
export function forgetAssetListings(): void {
  shared.clear();
}
