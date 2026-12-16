import { createHash } from 'node:crypto';
import { degrees, PDFDocument, rgb, StandardFonts } from 'pdf-lib';
import { translate } from '@signatrak/shared/i18n';
import type { FlattenedPdf } from './flatten';

const MARK = rgb(0.75, 0.1, 0.12);

/**
 * FRD-08 D4, AC-08-05: every page of a test envelope's documents and its
 * certificate says "PRUEBA — sin validez legal": large and faint across the
 * page, and small and clear along the top edge, so a crop cannot hide it.
 */
export async function watermarkTestPdf(pdfBytes: Uint8Array): Promise<FlattenedPdf> {
  const text = translate('pdf.testWatermark');
  const doc = await PDFDocument.load(pdfBytes, { updateMetadata: false });
  const font = await doc.embedFont(StandardFonts.HelveticaBold);
  for (const page of doc.getPages()) {
    const { x: left, y: bottom, width, height } = page.getCropBox();
    const angle = Math.atan2(height, width);
    const diagonal = Math.hypot(width, height);
    const size = Math.max(12, (diagonal * 0.75) / font.widthOfTextAtSize(text, 1));
    const textWidth = font.widthOfTextAtSize(text, size);
    const textHeight = font.heightAtSize(size, { descender: false });
    const cx = left + width / 2;
    const cy = bottom + height / 2;
    // drawText rotates around its origin: start half the text back along the angle.
    const cos = Math.cos(angle);
    const sin = Math.sin(angle);
    page.drawText(text, {
      x: cx - (textWidth / 2) * cos + (textHeight / 2) * sin,
      y: cy - (textWidth / 2) * sin - (textHeight / 2) * cos,
      size,
      font,
      color: MARK,
      opacity: 0.16,
      rotate: degrees((angle * 180) / Math.PI),
    });
    const bandSize = Math.min(10, Math.max(6, width / 60));
    page.drawText(text, {
      x: left + 12,
      y: bottom + height - 12 - bandSize,
      size: bandSize,
      font,
      color: MARK,
    });
  }
  const bytes = await doc.save({ useObjectStreams: false });
  return { bytes, sha256: createHash('sha256').update(bytes).digest('hex') };
}
