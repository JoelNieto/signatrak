import type { FieldType } from './enums';

/* FRD-09: how a field's text looks on the document. */

/** BR-09-01, BR-09-02: stored by name; the shade of a name never changes. */
export const FIELD_COLOURS = ['ink', 'black', 'blue', 'red', 'grey'] as const;
export type FieldColour = (typeof FIELD_COLOURS)[number];

export const FIELD_FONTS = ['sans', 'serif', 'mono'] as const;
export type FieldFont = (typeof FIELD_FONTS)[number];

export const FIELD_ALIGNS = ['left', 'center', 'right'] as const;
export type FieldAlign = (typeof FIELD_ALIGNS)[number];

/** FR-09-004, in points; Automático is null. */
export const FIELD_TEXT_SIZES = [8, 9, 10, 11, 12, 14, 16, 18, 20, 24] as const;

export interface FieldStyle {
  colour: FieldColour;
  bold: boolean;
  italic: boolean;
  /** Points; null is Automático (BR-09-03). */
  size: number | null;
  align: FieldAlign;
  font: FieldFont;
}

/** BR-09-08: what a field with no stored style prints with. */
export const DEFAULT_FIELD_STYLE: FieldStyle = {
  colour: 'ink',
  bold: false,
  italic: false,
  size: null,
  align: 'left',
  font: 'sans',
};

/** Red, green and blue from 0 to 1, as PDF colours are written. */
export const FIELD_COLOUR_RGB: Record<FieldColour, readonly [number, number, number]> = {
  ink: [0.08, 0.1, 0.16],
  black: [0, 0, 0],
  blue: [0.11, 0.3, 0.75],
  red: [0.7, 0.12, 0.12],
  grey: [0.36, 0.39, 0.44],
};

export function fieldColourCss(colour: FieldColour): string {
  return `rgb(${FIELD_COLOUR_RGB[colour].map((c) => Math.round(c * 255)).join(', ')})`;
}

/** What can be styled: everything, the tick's colour only, or nothing (FRD-09 scope). */
export function fieldStyling(type: FieldType): 'text' | 'colour' | 'none' {
  if (type === 'signature' || type === 'initials') return 'none';
  return type === 'checkbox' ? 'colour' : 'text';
}

export type FieldStyleResult = { ok: true; style: FieldStyle | null } | { ok: false };

/**
 * BR-09-07: a style as stored, or a refusal when the type does not allow it or
 * a value is not on the lists. The default style is stored as null (BR-09-08).
 */
export function normalizeFieldStyle(
  type: FieldType,
  input: Partial<FieldStyle> | null | undefined,
): FieldStyleResult {
  if (!input) return { ok: true, style: null };
  const style: FieldStyle = {
    colour: input.colour ?? DEFAULT_FIELD_STYLE.colour,
    bold: input.bold ?? DEFAULT_FIELD_STYLE.bold,
    italic: input.italic ?? DEFAULT_FIELD_STYLE.italic,
    size: input.size ?? DEFAULT_FIELD_STYLE.size,
    align: input.align ?? DEFAULT_FIELD_STYLE.align,
    font: input.font ?? DEFAULT_FIELD_STYLE.font,
  };
  const listed =
    FIELD_COLOURS.includes(style.colour) &&
    FIELD_FONTS.includes(style.font) &&
    FIELD_ALIGNS.includes(style.align) &&
    (style.size === null || (FIELD_TEXT_SIZES as readonly number[]).includes(style.size));
  if (!listed) return { ok: false };

  const keys = Object.keys(DEFAULT_FIELD_STYLE) as (keyof FieldStyle)[];
  const changed = keys.filter((k) => style[k] !== DEFAULT_FIELD_STYLE[k]);
  if (changed.length === 0) return { ok: true, style: null };
  const styling = fieldStyling(type);
  if (styling === 'none') return { ok: false };
  if (styling === 'colour' && changed.some((k) => k !== 'colour')) return { ok: false };
  return { ok: true, style };
}

/**
 * BR-09-11: a text as it goes on the page: accents joined to their letter,
 * and invisible characters (joiners, direction marks) left out.
 */
export function printableText(text: string): string {
  return text
    .normalize('NFC')
    .replace(/[\u2028\u2029]/g, '\n')
    .replace(/[\u1680\u2000-\u200a\u202f\u205f\u3000]/g, ' ')
    .replace(/(?![\n\r\t])[\p{Cc}\p{Cf}]/gu, '');
}

/* ───────────── Layout: one rule for the PDF and the screen (FR-09-020) ───────────── */

/** Space left and right of the text, in points. */
export const FIELD_TEXT_PADDING = 2;
export const FIELD_LINE_SPACING = 1.2;
const AUTO_TEXT_SIZE = 11;
/** BR-09-10: the smallest size a new value may need, in points. */
export const MIN_READABLE_TEXT_SIZE = 6;

/** The width of a text at a size, in the font the caller draws with. */
export type TextWidth = (text: string, size: number) => number;

export interface FieldTextLayout {
  /** Points. */
  size: number;
  lines: string[];
}

/**
 * BR-09-03, BR-09-04: the size and lines a value prints with. A single line
 * shrinks to its box; several lines wrap first, then shrink until all of them
 * fit, so nothing of a signed value is ever left out. New values are kept at a
 * readable size before they get here (BR-09-10).
 */
export function layoutFieldText(
  text: string,
  box: { width: number; height: number },
  options: { size?: number | null; multiline?: boolean },
  widthOf: TextWidth,
): FieldTextLayout {
  const room = Math.max(1, box.width - FIELD_TEXT_PADDING * 2);
  const fixed = options.size ?? null;

  if (!options.multiline) {
    const line = text.replace(/\s+/g, ' ').trim();
    const size =
      fixed === null
        ? Math.min(AUTO_TEXT_SIZE, box.height * 0.7)
        : // Letters with their descenders take a little less than the font size.
          Math.min(fixed, box.height * 0.9);
    const width = widthOf(line, size);
    return { size: width > room ? (size * room) / width : size, lines: [line] };
  }

  let size = fixed ?? AUTO_TEXT_SIZE;
  let lines = wrapFieldText(text, size, room, widthOf);
  const overflows = () =>
    lines.length * size * FIELD_LINE_SPACING > box.height - FIELD_TEXT_PADDING ||
    // A word wider than the box. Automático leaves it, so older fields print the same (AC-09-02).
    (fixed !== null && lines.some((l) => widthOf(l, size) > room));
  while (size > 0.1 && overflows()) {
    size = size > 1 ? size - 0.5 : size * 0.9;
    lines = wrapFieldText(text, size, room, widthOf);
  }
  return { size, lines };
}

/** BR-09-10: whether a value prints complete, inside its box, at 6 pt or more. */
export function fieldTextFits(
  text: string,
  box: { width: number; height: number },
  options: { multiline?: boolean },
  widthOf: TextWidth,
): boolean {
  const room = Math.max(1, box.width - FIELD_TEXT_PADDING * 2);
  const size = MIN_READABLE_TEXT_SIZE;
  const lines = options.multiline
    ? wrapFieldText(text, size, room, widthOf)
    : [text.replace(/\s+/g, ' ').trim()];
  if (lines.some((line) => widthOf(line, size) > room)) return false;
  return (
    !options.multiline ||
    lines.length * size * FIELD_LINE_SPACING <= box.height - FIELD_TEXT_PADDING
  );
}

/** Wraps at word boundaries and keeps line breaks. */
export function wrapFieldText(
  text: string,
  size: number,
  room: number,
  widthOf: TextWidth,
): string[] {
  const lines: string[] = [];
  for (const paragraph of text.split(/\r?\n/)) {
    let line = '';
    for (const word of paragraph.split(/[ \t]+/).filter(Boolean)) {
      const next = line ? `${line} ${word}` : word;
      if (line && widthOf(next, size) > room) {
        lines.push(line);
        line = word;
      } else {
        line = next;
      }
    }
    lines.push(line);
  }
  return lines;
}
