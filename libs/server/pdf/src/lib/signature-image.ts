/** Longest side of a stored signature image, in pixels: crisp when stamped on a page. */
export const SIGNATURE_IMAGE_MAX_PX = 1200;

/**
 * BR-04-08: an adopted signature is stored as PNG. Decodes a PNG or JPG,
 * scales it down if larger than SIGNATURE_IMAGE_MAX_PX and re-encodes it as
 * PNG, which also drops any metadata the upload carried. Throws on bytes that
 * are not a decodable image.
 */
export async function signatureImageToPng(bytes: Uint8Array): Promise<Buffer> {
  const { createCanvas, loadImage } = await import('@napi-rs/canvas');
  const image = await loadImage(Buffer.from(bytes));
  const scale = Math.min(1, SIGNATURE_IMAGE_MAX_PX / Math.max(image.width, image.height));
  const width = Math.max(1, Math.round(image.width * scale));
  const height = Math.max(1, Math.round(image.height * scale));
  const canvas = createCanvas(width, height);
  canvas.getContext('2d').drawImage(image, 0, 0, width, height);
  return canvas.encode('png');
}
