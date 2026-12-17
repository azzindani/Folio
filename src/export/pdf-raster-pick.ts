// Browser twin of mcp/engine/pdf-build `pageImage`: hand jsPDF the smaller of
// the page's PNG and a high-quality JPEG. Grain, photos and soft shadows defeat
// PNG compression (a grained 1080×1350 carousel page at 2× is ~4.7 MB), while a
// flat page usually stays smaller — and lossless — as PNG.

export interface PageRaster { uri: string; fmt: 'PNG' | 'JPEG' }

/** Pick PNG or JPEG for one page raster; any decode/encode failure keeps PNG. */
export async function smallerPageRaster(pngUrl: string, quality = 0.95): Promise<PageRaster> {
  const png: PageRaster = { uri: pngUrl, fmt: 'PNG' };
  try {
    const img = new Image();
    img.src = pngUrl;
    await img.decode();
    const canvas = document.createElement('canvas');
    canvas.width = img.naturalWidth;
    canvas.height = img.naturalHeight;
    const ctx = canvas.getContext('2d');
    if (!ctx) return png;
    ctx.fillStyle = '#ffffff'; // JPEG has no alpha — flatten onto white like the server raster
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(img, 0, 0);
    const jpg = canvas.toDataURL('image/jpeg', quality);
    return jpg.startsWith('data:image/jpeg') && jpg.length < pngUrl.length ? { uri: jpg, fmt: 'JPEG' } : png;
  } catch {
    return png;
  }
}
