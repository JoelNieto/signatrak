import { describe, expect, it } from 'vitest';
import {
  DEFAULT_FIELD_STYLE,
  FIELD_COLOUR_RGB,
  FIELD_COLOURS,
  fieldTextFits,
  layoutFieldText,
  normalizeFieldStyle,
  printableText,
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

describe('text that does not fit (BR-09-04, BR-09-10)', () => {
  const widthOf = (text: string, size: number) => text.length * size * 0.5;

  it('BR-09-04: several lines keep shrinking below 6 pt instead of losing any', () => {
    const text = Array.from({ length: 30 }, (_, i) => `línea ${i + 1}`).join('\n');
    const box = { width: 200, height: 40 };
    const { size, lines } = layoutFieldText(text, box, { multiline: true }, widthOf);
    expect(lines).toHaveLength(30);
    expect(30 * size * 1.2).toBeLessThanOrEqual(38);
  });

  it('BR-09-10: one line fits while it prints at 6 pt or more', () => {
    const box = { width: 64, height: 20 }; // 60 pt of room: 20 characters at 6 pt
    expect(fieldTextFits('x'.repeat(20), box, {}, widthOf)).toBe(true);
    expect(fieldTextFits('x'.repeat(21), box, {}, widthOf)).toBe(false);
    expect(fieldTextFits('', box, {}, widthOf)).toBe(true);
  });

  it('BR-09-10: several lines must fit in height, and each word in width', () => {
    const box = { width: 64, height: 24 }; // three lines of 7.2 pt
    const fits = (text: string) => fieldTextFits(text, box, { multiline: true }, widthOf);
    expect(fits('uno\ndos\ntres')).toBe(true);
    expect(fits('uno\ndos\ntres\ncuatro')).toBe(false);
    expect(fits('x'.repeat(21))).toBe(false);
  });

  it('BR-09-10: what fits is never laid out below 6 pt', () => {
    const box = { width: 104, height: 46 };
    for (let n = 1; n < 60; n++) {
      const text = 'palabra '.repeat(n).trim();
      for (const size of [null, 8, 11, 24]) {
        const laid = layoutFieldText(text, box, { size, multiline: true }, widthOf);
        if (fieldTextFits(text, box, { multiline: true }, widthOf)) {
          expect(laid.size).toBeGreaterThanOrEqual(6);
        }
      }
    }
  });

  it('BR-09-11: accents join their letter and invisible characters are left out', () => {
    expect(printableText('Pe\u0301rez\u200b\u200e')).toBe('Pérez');
    expect(printableText('uno\ndos\ttres')).toBe('uno\ndos\ttres');
    expect(printableText('a\u2009b\u2028c\u0007')).toBe('a b\nc');
    expect(printableText('Ñandú “x” – €')).toBe('Ñandú “x” – €');
  });
});
