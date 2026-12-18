/**
 * Cache policy for files served from /__project_files.
 *
 * Every file here went out `no-store`, so each open of a design on a phone
 * downloaded the project's fonts (912 KB for brand-posts) and its images
 * again (measured 2026-12-18). Now:
 *   - design YAML stays no-store — an MCP edit must show on the next load;
 *   - `?v=<content hash>` (fonts registered from the asset listing) is
 *     immutable: a new file is a new URL;
 *   - anything else revalidates: an ETag from size + mtime answers 304 with no
 *     body while the file is unchanged, and a replaced file changes the tag.
 */
import * as fs from 'fs';

export interface FileCaching { headers: Record<string, string>; notModified: boolean }

export function projectFileCaching(req: Request, url: URL, target: string): FileCaching {
  if (target.endsWith('.yaml') || target.endsWith('.yml')) return { headers: { 'Cache-Control': 'no-store' }, notModified: false };
  if (url.searchParams.has('v')) return { headers: { 'Cache-Control': 'private, max-age=31536000, immutable' }, notModified: false };
  let etag = '';
  try {
    const st = fs.statSync(target);
    etag = `"f${st.size.toString(36)}-${Math.floor(st.mtimeMs).toString(36)}"`;
  } catch {
    return { headers: { 'Cache-Control': 'no-store' }, notModified: false };
  }
  const headers = { 'Cache-Control': 'private, no-cache', ETag: etag };
  return { headers, notModified: req.headers.get('if-none-match') === etag };
}
