import { describe, expect, it } from 'vitest';
import { createCanvas, loadImage } from '@napi-rs/canvas';
import { LogoRejected, organizationLogoToPng } from './organization-logo';

const PNG_MAGIC = [0x89, 0x50, 0x4e, 0x47];

describe('organizationLogoToPng (FR-02-030, BR-02-09)', () => {
  it('re-encodes a JPEG as PNG and scales a large one down', async () => {
    const canvas = createCanvas(1600, 400);
    canvas.getContext('2d').fillRect(10, 10, 300, 100);
    const png = await organizationLogoToPng(await canvas.encode('jpeg'));
    expect([...png.subarray(0, 4)]).toEqual(PNG_MAGIC);
    const out = await loadImage(png);
    expect(out.width).toBe(800);
    expect(out.height).toBe(200);
  });

  it('refuses logos narrower than 200 px', async () => {
    const small = createCanvas(150, 60);
    await expect(organizationLogoToPng(await small.encode('png'))).rejects.toMatchObject({
      problem: 'logoTooSmall',
    });
  });

  it('BR-02-09: SVG and other types are refused', async () => {
    const svg = new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg"></svg>');
    await expect(organizationLogoToPng(svg)).rejects.toBeInstanceOf(LogoRejected);
  });

  it('FR-02-030: more than 1 MB is refused before decoding', async () => {
    const big = new Uint8Array(1024 * 1024 + 1);
    big.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    await expect(organizationLogoToPng(big)).rejects.toMatchObject({ problem: 'logoTooLarge' });
  });
});
