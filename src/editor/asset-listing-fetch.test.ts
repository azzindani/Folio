import { describe, it, expect, vi, beforeEach } from 'vitest';
import { fetchAssetListing, forgetAssetListings } from './asset-listing-fetch';

describe('fetchAssetListing', () => {
  beforeEach(() => {
    forgetAssetListings();
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ assets: [{ path: 'a.png' }] }), { status: 200 })));
  });

  it('callers asking together share one request and one body', async () => {
    const [a, b, c] = await Promise.all([fetchAssetListing('p', {}), fetchAssetListing('p', {}), fetchAssetListing('p', {})]);
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(a).toBe(b);
    expect(c).toEqual({ assets: [{ path: 'a.png' }] });
  });

  it('fresh, a different project, or a forget asks again', async () => {
    await fetchAssetListing('p', {});
    await fetchAssetListing('p', {}, true);
    await fetchAssetListing('q', {});
    forgetAssetListings();
    await fetchAssetListing('p', {});
    expect(fetch).toHaveBeenCalledTimes(4);
  });

  it('a failed listing is null, never a throw', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('no', { status: 401 })));
    expect(await fetchAssetListing('p', {})).toBeNull();
  });
});
