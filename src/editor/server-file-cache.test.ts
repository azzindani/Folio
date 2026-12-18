import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { projectFileCaching } from './server-file-cache';

describe('projectFileCaching', () => {
  let dir = '';
  const at = (name: string): string => path.join(dir, name);
  const req = (etag?: string): Request => new Request('http://x/', etag ? { headers: { 'If-None-Match': etag } } : {});
  beforeAll(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'folio-fcache-'));
    fs.writeFileSync(at('a.design.yaml'), 'x: 1');
    fs.writeFileSync(at('f.ttf'), 'font');
  });
  afterAll(() => fs.rmSync(dir, { recursive: true, force: true }));

  it('never caches a design: an MCP edit must show on the next load', () => {
    expect(projectFileCaching(req(), new URL('http://x/a.design.yaml?v=1'), at('a.design.yaml')).headers['Cache-Control']).toBe('no-store');
  });

  it('a versioned URL is immutable', () => {
    expect(projectFileCaching(req(), new URL('http://x/f.ttf?v=abc'), at('f.ttf')).headers['Cache-Control']).toContain('immutable');
  });

  it('anything else revalidates by size + mtime', () => {
    const first = projectFileCaching(req(), new URL('http://x/f.ttf'), at('f.ttf'));
    expect(first.headers['Cache-Control']).toBe('private, no-cache');
    expect(first.notModified).toBe(false);
    const tag = first.headers['ETag'] ?? '';
    expect(projectFileCaching(req(tag), new URL('http://x/f.ttf'), at('f.ttf')).notModified).toBe(true);
    fs.writeFileSync(at('f.ttf'), 'a new font');
    expect(projectFileCaching(req(tag), new URL('http://x/f.ttf'), at('f.ttf')).notModified).toBe(false);
  });
});
