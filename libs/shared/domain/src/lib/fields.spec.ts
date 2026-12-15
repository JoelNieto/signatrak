import { describe, expect, it } from 'vitest';
import { validateFieldPlacement } from './fields';
import { nextSignerColour } from './signer-colours';

const letter = [
  { width: 612, height: 792 },
  { width: 612, height: 792 },
];
const sig = { type: 'signature' as const, page: 2, x: 400, y: 700, width: 165, height: 57 };

describe('validateFieldPlacement', () => {
  it('FR-03-025: accepts a field inside the page in PDF points', () => {
    expect(validateFieldPlacement({ ...sig, x: 447, y: 735 }, letter)).toEqual([]);
  });

  it('rejects pages that do not exist and fields that overflow', () => {
    expect(validateFieldPlacement({ ...sig, page: 3 }, letter)).toEqual(['pageOutOfRange']);
    expect(validateFieldPlacement({ ...sig, x: 500 }, letter)).toEqual(['outsidePage']);
    expect(validateFieldPlacement({ ...sig, x: -1 }, letter)).toEqual(['outsidePage']);
  });

  it('FR-03-022: signature and initials keep a minimum size', () => {
    expect(validateFieldPlacement({ ...sig, width: 40, height: 20 }, letter)).toEqual(['tooSmall']);
  });

  it('FR-03-023: a Lista needs a label too', () => {
    const lista = { type: 'dropdown' as const, page: 1, x: 10, y: 10, width: 150, height: 20 };
    expect(validateFieldPlacement(lista, letter)).toEqual(['labelRequired']);
    expect(validateFieldPlacement({ ...lista, label: 'Jornada' }, letter)).toEqual([]);
  });

  it('FR-03-023: text fields need a label and a sane max length', () => {
    const text = { type: 'text' as const, page: 1, x: 10, y: 10, width: 150, height: 20 };
    expect(validateFieldPlacement(text, letter)).toEqual(['labelRequired']);
    expect(validateFieldPlacement({ ...text, label: 'Cédula', maxLength: 0 }, letter)).toEqual([
      'invalidMaxLength',
    ]);
    expect(validateFieldPlacement({ ...text, label: 'Cédula', maxLength: 20 }, letter)).toEqual([]);
  });
});

describe('nextSignerColour (FR-03-021)', () => {
  it('gives each signer a distinct slot', () => {
    expect(nextSignerColour([])).toBe('signer-1');
    expect(nextSignerColour(['signer-1', 'signer-3'])).toBe('signer-2');
  });
});
