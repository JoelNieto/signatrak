import { SIGNATURE_FONTS, type SignatureFont } from '@signatrak/shared/domain';

/*
 * Turns what the signer adopted (FR-04-030) into the PNG the API stores. The
 * typed styles are self-hosted handwriting fonts (copied from @fontsource
 * into /fonts by the web build), so nothing is fetched from third parties.
 */

export const SIGNATURE_FONT_FAMILIES: Record<SignatureFont, string> = {
  'dancing-script': 'Dancing Script',
  caveat: 'Caveat',
  'great-vibes': 'Great Vibes',
};

export { SIGNATURE_FONTS };

let fontsLoading: Promise<void> | null = null;

/** Loads the three handwriting fonts once; a no-op where FontFace is missing (tests). */
export function loadSignatureFonts(): Promise<void> {
  if (typeof FontFace === 'undefined' || typeof document === 'undefined') {
    return Promise.resolve();
  }
  fontsLoading ??= Promise.all(
    SIGNATURE_FONTS.map(async (font) => {
      const face = new FontFace(
        SIGNATURE_FONT_FAMILIES[font],
        `url(/fonts/${font}-latin-400-normal.woff2) format('woff2')`,
      );
      document.fonts.add(await face.load());
    }),
  ).then(
    () => undefined,
    () => undefined, // The preview falls back to a system face; the API still gets a PNG.
  );
  return fontsLoading;
}

/** The ink colour from the design tokens, for strokes and typed text. */
export function inkColour(): string {
  if (typeof document === 'undefined') return '#000';
  const value = getComputedStyle(document.documentElement).getPropertyValue('--color-ink').trim();
  return value || '#000';
}

/** Renders typed text in a handwriting font to a PNG (base64, no data: prefix). */
export function typedSignaturePng(text: string, font: SignatureFont): string | null {
  const canvas = document.createElement('canvas');
  const context = canvas.getContext('2d');
  if (!context) return null;
  const size = 96;
  const family = `${size}px "${SIGNATURE_FONT_FAMILIES[font]}", cursive`;
  context.font = family;
  const width = Math.ceil(context.measureText(text).width) + size;
  canvas.width = Math.min(width, 2400);
  canvas.height = Math.round(size * 1.8);
  context.font = family;
  context.fillStyle = inkColour();
  context.textBaseline = 'middle';
  context.fillText(text, size / 2, canvas.height / 2, canvas.width - size);
  return canvasPng(canvas);
}

export function canvasPng(canvas: HTMLCanvasElement): string | null {
  const url = canvas.toDataURL('image/png');
  const comma = url.indexOf(',');
  return comma > 0 ? url.slice(comma + 1) : null;
}

export function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  }
  return btoa(binary);
}
