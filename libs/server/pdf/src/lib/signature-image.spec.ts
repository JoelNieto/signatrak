import { describe, expect, it } from 'vitest';
import { createCanvas } from '@napi-rs/canvas';
import { SIGNATURE_IMAGE_MAX_PX, sampleSignaturePng, signatureImageToPng } from './signature-image';

const PNG_MAGIC = [0x89, 0x50, 0x4e, 0x47];

describe('signatureImageToPng (BR-04-08)', () => {
  it('converts a JPG to PNG', async () => {
    const canvas = createCanvas(300, 100);
    canvas.getContext('2d').fillRect(10, 10, 100, 50);
    const png = await signatureImageToPng(await canvas.encode('jpeg'));
    expect([...png.subarray(0, 4)]).toEqual(PNG_MAGIC);
  });

  it('scales down large images', async () => {
    const big = createCanvas(4000, 1000);
    const { loadImage } = await import('@napi-rs/canvas');
    const out = await loadImage(await signatureImageToPng(await big.encode('png')));
    expect(out.width).toBe(SIGNATURE_IMAGE_MAX_PX);
    expect(out.height).toBe(300);
  });

  it('rejects bytes that are not an image', async () => {
    await expect(signatureImageToPng(new TextEncoder().encode('no soy imagen'))).rejects.toThrow();
  });
});

describe('sampleSignaturePng (FR-03-028)', () => {
  it('draws a wide signature and narrower initials', async () => {
    const { loadImage } = await import('@napi-rs/canvas');
    const signature = await loadImage(await sampleSignaturePng('signature'));
    const initials = await loadImage(await sampleSignaturePng('initials'));
    expect(signature.width).toBeGreaterThan(initials.width);
  });
});
