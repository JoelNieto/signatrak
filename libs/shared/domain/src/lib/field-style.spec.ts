import { describe, expect, it } from 'vitest';
import {
  DEFAULT_FIELD_STYLE,
  FIELD_COLOUR_RGB,
  FIELD_COLOURS,
  layoutFieldText,
  normalizeFieldStyle,
  type FieldStyle,
} from './field-style';

/** Every letter is half as wide as the text is tall. */
const widthOf = (text: string, size: number) => text.length * size * 0.5;

describe('field styles (FRD-09)', () => {
  it.each(FIELD_COLOURS)('BR-09-01: %s has a contrast of at least 4.5:1 on white', (colour) => {
    const [r, g, b] = FIELD_COLOUR_RGB[colour].map((c) =>
      c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4,
    );
    const luminance = 0.2126 * r + 0.7152 * g + 0.0722 * b;
    expect(1.05 / (luminance + 0.05)).toBeGreaterThanOrEqual(4.5);
  });

  it('BR-09-08: no style and the default style are both stored as nothing', () => {
    expect(normalizeFieldStyle('text', null)).toEqual({ ok: true, style: null });
    expect(normalizeFieldStyle('text', undefined)).toEqual({ ok: true, style: null });
    expect(normalizeFieldStyle('signature', DEFAULT_FIELD_STYLE)).toEqual({
      ok: true,
      style: null,
    });
  });

  it('completes a partial style with the defaults', () => {
    expect(normalizeFieldStyle('name', { bold: true, size: 14 })).toEqual({
      ok: true,
      style: { ...DEFAULT_FIELD_STYLE, bold: true, size: 14 },
    });
  });

  it('BR-09-07, AC-09-10: refuses what the type does not allow or is not listed', () => {
    const refused = { ok: false };
    expect(normalizeFieldStyle('signature', { bold: true })).toEqual(refused);
    expect(normalizeFieldStyle('initials', { colour: 'blue' })).toEqual(refused);
    expect(normalizeFieldStyle('checkbox', { colour: 'red', bold: true })).toEqual(refused);
    expect(normalizeFieldStyle('checkbox', { colour: 'red' })).toMatchObject({ ok: true });
    expect(normalizeFieldStyle('text', { size: 13 })).toEqual(refused);
    expect(normalizeFieldStyle('text', { colour: 'gold' } as unknown as FieldStyle)).toEqual(
      refused,
    );
  });
});

describe('layoutFieldText (FR-09-020)', () => {
  it('BR-09-03: Automático is 11 pt, or 70% of a low box', () => {
    expect(layoutFieldText('Ana', { width: 200, height: 40 }, {}, widthOf).size).toBe(11);
    expect(layoutFieldText('Ana', { width: 200, height: 10 }, {}, widthOf).size).toBe(7);
  });

  it('BR-09-04, AC-09-03: a fixed size holds while it fits, then shrinks to the box', () => {
    const size = (text: string, width: number, height: number) =>
      layoutFieldText(text, { width, height }, { size: 24 }, widthOf).size;
    expect(size('Ana', 200, 40)).toBe(24);
    expect(size('Ana', 200, 20)).toBe(18); // too tall
    expect(widthOf('x'.repeat(40), size('x'.repeat(40), 104, 40))).toBeCloseTo(100); // too wide
  });

  it('BR-09-04: several lines wrap first, then shrink until they fit', () => {
    const box = { width: 104, height: 60 };
    const few = layoutFieldText('uno dos\ntres', box, { size: 20, multiline: true }, widthOf);
    expect(few).toEqual({ size: 20, lines: ['uno dos', 'tres'] });
    const many = layoutFieldText(
      'palabra '.repeat(12),
      box,
      { size: 20, multiline: true },
      widthOf,
    );
    expect(many.size).toBeLessThan(20);
    expect(many.lines.length * many.size * 1.2).toBeLessThanOrEqual(58);
  });

  it('BR-09-04: a word wider than the box shrinks a fixed size', () => {
    const { size } = layoutFieldText(
      'x'.repeat(20),
      { width: 104, height: 60 },
      { size: 24, multiline: true },
      widthOf,
    );
    expect(widthOf('x'.repeat(20), size)).toBeLessThanOrEqual(100);
  });
});
