/** FR-02-031, XR-09: brand colours must read on white at least this well. */
export const BRAND_MIN_CONTRAST = 3;

/** XR-13: Seal Gold is reserved for certification, in light and dark themes. */
const SEAL_GOLDS = ['#b7871a', '#7a5a0e', '#e9b949'];
/** How close (RGB distance) a colour may come to Seal Gold before it reads as it. */
const SEAL_GOLD_DISTANCE = 48;

export type BrandColourProblem = 'brandColourInvalid' | 'brandLowContrast' | 'brandSealGold';

/** `#RGB` or `#RRGGBB`, any case → `#rrggbb`; null if it is not a hex colour. */
export function normalizeHexColour(input: string): string | null {
  const value = input.trim().toLowerCase();
  const short = /^#([0-9a-f])([0-9a-f])([0-9a-f])$/.exec(value);
  if (short) return `#${short[1]}${short[1]}${short[2]}${short[2]}${short[3]}${short[3]}`;
  return /^#[0-9a-f]{6}$/.test(value) ? value : null;
}

function rgb(hex: string): [number, number, number] {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

/** WCAG 2.x relative luminance. */
function luminance(hex: string): number {
  const [r, g, b] = rgb(hex).map((c) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** WCAG contrast ratio between two `#rrggbb` colours (1 to 21). */
export function contrastRatio(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

function nearSealGold(hex: string): boolean {
  const [r, g, b] = rgb(hex);
  return SEAL_GOLDS.some((gold) => {
    const [gr, gg, gb] = rgb(gold);
    return Math.hypot(r - gr, g - gg, b - gb) < SEAL_GOLD_DISTANCE;
  });
}

/**
 * FR-02-031: a brand colour is kept only if it has 3:1 contrast against white
 * (XR-09) and is not Seal Gold (XR-13). Returns the normalized colour or why not.
 */
export function checkBrandColour(
  input: string,
): { ok: true; colour: string } | { ok: false; problem: BrandColourProblem } {
  const colour = normalizeHexColour(input);
  if (!colour) return { ok: false, problem: 'brandColourInvalid' };
  if (nearSealGold(colour)) return { ok: false, problem: 'brandSealGold' };
  if (contrastRatio(colour, '#ffffff') < BRAND_MIN_CONTRAST) {
    return { ok: false, problem: 'brandLowContrast' };
  }
  return { ok: true, colour };
}
