import { describe, expect, it } from 'vitest';
import { translate } from './translate';
import { formatDateTime, formatDateTimeUtc } from './format';

describe('translate', () => {
  it('returns es-PA copy exactly as specified in FRD-03', () => {
    expect(translate('upload.invalidType')).toBe('Solo puedes subir archivos PDF.');
    expect(translate('envelope.status.completed')).toBe('Firmado');
  });

  it('fills placeholders', () => {
    expect(translate('send.missingSignature', { nombre: 'Beto' })).toBe(
      'Beto necesita al menos un campo de Firma.',
    );
    expect(translate('send.success', { n: 3 })).toBe(
      'Listo. Enviamos el sobre a 3 destinatario(s).',
    );
  });

  it('leaves missing placeholders visible', () => {
    expect(translate('send.missingSignature', {})).toBe(
      '{nombre} necesita al menos un campo de Firma.',
    );
  });
});

describe('formatDateTime', () => {
  it('formats in America/Panama as dd/mm/aaaa HH:mm (XR-02)', () => {
    expect(formatDateTime('2026-12-13T02:05:00Z')).toBe('12/12/2026 21:05');
  });
});

describe('formatDateTimeUtc', () => {
  it('formats the same instant in UTC for the audit trail (XR-02)', () => {
    expect(formatDateTimeUtc('2026-12-13T02:05:00Z')).toBe('13/12/2026 02:05');
  });
});
