export interface RasterImage {
  png: Uint8Array;
  width: number;
  height: number;
}

/**
 * The SignaTrak logo file as a PNG for emails (FR-07-012), since mail clients
 * don't show SVG. The logo file itself is drawn; the wordmark is never retyped.
 */
export async function rasterizeSvg(svg: string, width: number): Promise<RasterImage> {
  const { createCanvas, loadImage } = await import('@napi-rs/canvas');
  const image = await loadImage(Buffer.from(svg, 'utf8'));
  const height = Math.round((image.height * width) / image.width);
  const canvas = createCanvas(width, height);
  canvas.getContext('2d').drawImage(image, 0, 0, width, height);
  return { png: await canvas.encode('png'), width, height };
}

/** Width and height from a PNG's header, or null if it isn't a PNG. */
export function pngSize(bytes: Uint8Array): { width: number; height: number } | null {
  const isPng =
    bytes.length >= 24 &&
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47 &&
    String.fromCharCode(...bytes.subarray(12, 16)) === 'IHDR';
  if (!isPng) return null;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  return { width: view.getUint32(16), height: view.getUint32(20) };
}

/** Scales a size down (never up) to fit in a box, keeping its proportions. */
export function fitWithin(
  size: { width: number; height: number },
  box: { width: number; height: number },
): { width: number; height: number } {
  const scale = Math.min(1, box.width / size.width, box.height / size.height);
  return {
    width: Math.max(1, Math.round(size.width * scale)),
    height: Math.max(1, Math.round(size.height * scale)),
  };
}
