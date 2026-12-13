import { openWithPdfJs } from './pdfjs';

export interface RenderedPage {
  png: Buffer;
  width: number;
  height: number;
}

/** Longest side of an editor page image, in pixels: sharp at 150% zoom on a tablet. */
export const PAGE_IMAGE_MAX_PX = 1600;

/** Renders one page (1-based) to PNG for the field editor (FR-03-003). */
export async function renderPdfPage(
  bytes: Uint8Array,
  pageNumber: number,
  maxPx = PAGE_IMAGE_MAX_PX,
): Promise<RenderedPage> {
  const { pdf, close } = await openWithPdfJs(bytes);
  try {
    if (!Number.isInteger(pageNumber) || pageNumber < 1 || pageNumber > pdf.numPages) {
      throw new RangeError(`Page ${pageNumber} does not exist`);
    }
    const page = await pdf.getPage(pageNumber);
    const base = page.getViewport({ scale: 1 });
    const viewport = page.getViewport({ scale: maxPx / Math.max(base.width, base.height) });
    const { createCanvas } = await import('@napi-rs/canvas');
    const canvas = createCanvas(Math.ceil(viewport.width), Math.ceil(viewport.height));
    const context = canvas.getContext('2d');
    context.fillStyle = '#ffffff';
    context.fillRect(0, 0, canvas.width, canvas.height);
    await page.render({
      canvas: canvas as unknown as HTMLCanvasElement,
      canvasContext: context as unknown as CanvasRenderingContext2D,
      viewport,
    }).promise;
    page.cleanup();
    return { png: await canvas.encode('png'), width: canvas.width, height: canvas.height };
  } finally {
    await close();
  }
}
