import { describe, it, expect } from 'vitest';
import { Resvg } from '@resvg/resvg-js';
import { encodeTinyPng, tinyPngUri } from './tiny-png';
import { decodePNG } from '../utils/png-codec';

describe('tiny-png', () => {
  it('round-trips RGBA pixels through a standard decoder', () => {
    const w = 7, h = 5;
    const px = new Uint8Array(w * h * 4).map((_, i) => (i * 29) % 256);
    const img = decodePNG(Buffer.from(encodeTinyPng(w, h, px)));
    expect([img.width, img.height]).toEqual([w, h]);
    expect(Buffer.from(img.pixels).equals(Buffer.from(px))).toBe(true);
  });

  it('spans several stored blocks past 64 KB', () => {
    const w = 200, h = 100;
    const px = new Uint8Array(w * h * 4).map((_, i) => (i * 7) % 256);
    expect(Buffer.from(decodePNG(Buffer.from(encodeTinyPng(w, h, px))).pixels).equals(Buffer.from(px))).toBe(true);
  });

  it('is a data URI resvg draws', () => {
    const uri = tinyPngUri(2, 1, new Uint8Array([255, 0, 0, 255, 0, 0, 255, 255]));
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="2" height="1"><image width="2" height="1" href="${uri}" image-rendering="pixelated"/></svg>`;
    const out = new Resvg(svg).render().pixels;
    expect([out[0], out[2], out[4], out[6]]).toEqual([255, 0, 0, 255]);
  });
});
