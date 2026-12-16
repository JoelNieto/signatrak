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

/**
 * FR-03-028: a stand-in signature (or initials, narrower) for the PDF preview:
 * a drawn stroke, so no font has to be installed on the server.
 */
export async function sampleSignaturePng(kind: 'signature' | 'initials'): Promise<Buffer> {
  const { createCanvas } = await import('@napi-rs/canvas');
  const width = kind === 'signature' ? 600 : 240;
  const height = 200;
  const canvas = createCanvas(width, height);
  const ctx = canvas.getContext('2d');
  ctx.strokeStyle = '#1a2340';
  ctx.lineWidth = 7;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.beginPath();
  const loops = kind === 'signature' ? 5 : 2;
  const step = (width - 60) / loops;
  ctx.moveTo(30, 130);
  for (let i = 0; i < loops; i++) {
    const x = 30 + i * step;
    ctx.bezierCurveTo(x + step * 0.3, 20, x + step * 0.5, 190, x + step, 110);
  }
  ctx.moveTo(40, 165);
  ctx.lineTo(width - 40, 155);
  ctx.stroke();
  return canvas.encode('png');
}
