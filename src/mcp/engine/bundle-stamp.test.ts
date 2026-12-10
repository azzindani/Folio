import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { bundleFreshness, compareStamp, fileHash, _resetBundleFreshness } from './bundle-stamp';

let root: string;
beforeEach(() => {
  _resetBundleFreshness();
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'folio-stamp-'));
  fs.mkdirSync(path.join(root, 'src'), { recursive: true });
  fs.mkdirSync(path.join(root, 'dist', 'assets'), { recursive: true });
  fs.writeFileSync(path.join(root, 'src', 'a.ts'), 'export const a = 1;');
  fs.writeFileSync(path.join(root, 'src', 'b.ts'), 'export const b = 2;');
});
afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

const stamp = (): void => fs.writeFileSync(path.join(root, 'dist', 'assets', 'build-stamp.json'), JSON.stringify({
  built: '2026-12-10T00:00:00Z',
  files: Object.fromEntries(['src/a.ts', 'src/b.ts'].map(f => [f, fileHash(fs.readFileSync(path.join(root, f)))])),
}));

describe('editor bundle freshness', () => {
  it('fresh when every bundled source is unchanged', () => {
    stamp();
    expect(bundleFreshness(path.join(root, 'dist'), root).fresh).toBe(true);
  });

  it('names the sources that changed (or vanished) since the build', () => {
    stamp();
    fs.writeFileSync(path.join(root, 'src', 'b.ts'), 'export const b = 3;');
    fs.rmSync(path.join(root, 'src', 'a.ts'));
    const f = bundleFreshness(path.join(root, 'dist'), root);
    expect(f.fresh).toBe(false);
    expect(f.stale_files).toEqual(['src/a.ts', 'src/b.ts']);
    expect(f.note).toContain('2 client source change');
  });

  it('unknown without a stamp; compareStamp is pure over the files', () => {
    expect(bundleFreshness(path.join(root, 'dist'), root).fresh).toBeNull();
    expect(compareStamp({ built: '', files: { 'src/a.ts': fileHash('export const a = 1;') } }, root)).toEqual([]);
  });
});
