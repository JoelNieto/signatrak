/** FR-02-030 */
export const LOGO_MAX_BYTES = 1024 * 1024;
export const LOGO_MIN_WIDTH = 200;
/** Wide enough for a crisp header on high-density screens; larger uploads are scaled down. */
export const LOGO_MAX_WIDTH = 800;
export const LOGO_MAX_HEIGHT = 400;

export type LogoProblem = 'logoTooLarge' | 'logoType' | 'logoTooSmall';

export class LogoRejected extends Error {
  constructor(readonly problem: LogoProblem) {
    super(problem);
  }
}

const isPng = (b: Uint8Array) =>
  b.length > 8 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47;
const isJpeg = (b: Uint8Array) => b.length > 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff;

/**
 * FR-02-030, BR-02-09: an organization logo, PNG or JPEG only (never SVG), up
 * to 1 MB and at least 200 px wide. Re-encoded as PNG, which drops any
 * metadata, and scaled down to fit the header.
 */
export async function organizationLogoToPng(bytes: Uint8Array): Promise<Buffer> {
  if (bytes.length > LOGO_MAX_BYTES) throw new LogoRejected('logoTooLarge');
  if (!isPng(bytes) && !isJpeg(bytes)) throw new LogoRejected('logoType');
  const { createCanvas, loadImage } = await import('@napi-rs/canvas');
  let image: Awaited<ReturnType<typeof loadImage>>;
  try {
    image = await loadImage(Buffer.from(bytes));
  } catch {
    throw new LogoRejected('logoType');
  }
  if (image.width < LOGO_MIN_WIDTH) throw new LogoRejected('logoTooSmall');
  const scale = Math.min(1, LOGO_MAX_WIDTH / image.width, LOGO_MAX_HEIGHT / image.height);
  const width = Math.max(1, Math.round(image.width * scale));
  const height = Math.max(1, Math.round(image.height * scale));
  const canvas = createCanvas(width, height);
  canvas.getContext('2d').drawImage(image, 0, 0, width, height);
  return canvas.encode('png');
}
