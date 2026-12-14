import { describe, expect, it } from 'vitest';
import { checkBrandColour, contrastRatio, normalizeHexColour } from './brand-colour';

describe('brand colour', () => {
  it('normalizes #RGB and #RRGGBB', () => {
    expect(normalizeHexColour(' #1A4 ')).toBe('#11aa44');
    expect(normalizeHexColour('#0B3D91')).toBe('#0b3d91');
    expect(normalizeHexColour('red')).toBeNull();
    expect(normalizeHexColour('#12345')).toBeNull();
  });

  it('computes WCAG contrast', () => {
    expect(contrastRatio('#000000', '#ffffff')).toBeCloseTo(21, 5);
    expect(contrastRatio('#ffffff', '#ffffff')).toBeCloseTo(1, 5);
  });

  it('FR-02-031 / AC-02-11: below 3:1 against white is refused', () => {
    expect(checkBrandColour('#0b3d91')).toEqual({ ok: true, colour: '#0b3d91' });
    expect(checkBrandColour('#ffd400')).toEqual({ ok: false, problem: 'brandLowContrast' });
    expect(checkBrandColour('#a0a0a0')).toEqual({ ok: false, problem: 'brandLowContrast' });
    expect(checkBrandColour('#767676').ok).toBe(true);
  });

  it('XR-13: Seal Gold and colours close to it cannot be chosen', () => {
    expect(checkBrandColour('#B7871A')).toEqual({ ok: false, problem: 'brandSealGold' });
    expect(checkBrandColour('#7a5a0e')).toEqual({ ok: false, problem: 'brandSealGold' });
    expect(checkBrandColour('#b88a20')).toEqual({ ok: false, problem: 'brandSealGold' });
  });

  it('refuses text that is not a colour', () => {
    expect(checkBrandColour('url(javascript:1)')).toEqual({
      ok: false,
      problem: 'brandColourInvalid',
    });
  });
});
