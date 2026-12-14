import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { fitWithin, pngSize, rasterizeSvg } from './raster';

const logo = readFileSync(
  join(__dirname, '../../../../../apps/web/public/logos/signatrak-horizontal-color.svg'),
  'utf8',
);

describe('raster (FR-07-011, FR-07-012)', () => {
  it('draws the SignaTrak logo file as a PNG of the asked width', async () => {
    const image = await rasterizeSvg(logo, 320);
    expect(image.width).toBe(320);
    expect(pngSize(image.png)).toEqual({ width: 320, height: image.height });
    expect(image.height).toBeGreaterThan(40);
  });

  it('reads nothing from bytes that are not a PNG', () => {
    expect(pngSize(new Uint8Array([0xff, 0xd8, 0xff, 0xe0]))).toBeNull();
  });

  it('scales a logo down into the email header box, never up', () => {
    expect(fitWithin({ width: 800, height: 400 }, { width: 200, height: 80 })).toEqual({
      width: 160,
      height: 80,
    });
    expect(fitWithin({ width: 100, height: 40 }, { width: 200, height: 80 })).toEqual({
      width: 100,
      height: 40,
    });
  });
});
