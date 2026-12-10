import { describe, it, expect } from 'vitest';
import { bundledFaces, fontsRoute } from './server-fonts';

describe('/__fonts — the faces the export draws with', () => {
  it('names each file by its real family, weight and style', () => {
    const faces = bundledFaces();
    const serif = faces.filter(f => f.family === 'Source Serif 4');
    expect(serif.length).toBeGreaterThan(1);
    expect(serif.find(f => f.file === 'SourceSerif4-SemiBold.ttf')?.weight).toBe(600);
    expect(faces.find(f => f.file === 'Inter-Bold.ttf')).toMatchObject({ family: 'Inter', weight: 700, style: 'normal' });
  });

  it('serves a bundled file and refuses anything else', async () => {
    const ok = fontsRoute('/__fonts/Inter-Bold.ttf');
    expect(ok?.status).toBe(200);
    expect(ok?.headers.get('Content-Type')).toBe('font/ttf');
    expect((await ok?.arrayBuffer())?.byteLength).toBeGreaterThan(10_000);
    expect(fontsRoute('/__fonts/..%2Fengine%2Ffonts.ts')?.status).toBe(404);
    expect(fontsRoute('/__fonts/manifest.json')?.status).toBe(404);
    expect(fontsRoute('/other')).toBeNull();
  });
});
