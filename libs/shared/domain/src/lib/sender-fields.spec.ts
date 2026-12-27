import { describe, expect, it } from 'vitest';
import {
  formatSenderValue,
  normalizeDropdownOptions,
  normalizeSenderFieldConfig,
  SENDER_ONLY_FIELD_TYPES,
  senderFieldKeyFor,
  validateSenderValue,
} from './sender-fields';
import { validateForSend } from './send-validation';

describe('normalizeSenderFieldConfig (FR-05-051)', () => {
  it('needs a label of up to 60 characters', () => {
    expect(normalizeSenderFieldConfig({ type: 'text', label: ' ', required: true })).toEqual({
      ok: false,
      issues: ['labelRequired'],
    });
    expect(
      normalizeSenderFieldConfig({ type: 'text', label: 'x'.repeat(61), required: true }),
    ).toEqual({ ok: false, issues: ['labelTooLong'] });
  });

  it('keeps only the settings that apply to the type', () => {
    const result = normalizeSenderFieldConfig({
      type: 'date',
      label: ' Fecha de inicio ',
      required: true,
      maxLength: 40,
      options: ['a', 'b'],
      decimals: 2,
    });
    expect(result).toEqual({
      ok: true,
      config: {
        type: 'date',
        label: 'Fecha de inicio',
        required: true,
        maxLength: null,
        multiline: false,
        minValue: null,
        maxValue: null,
        decimals: null,
        options: null,
        defaultValue: null,
      },
    });
  });

  it('limits Texto to 1,000 characters', () => {
    const issues = (max: number) =>
      normalizeSenderFieldConfig({ type: 'text', label: 'Puesto', required: true, maxLength: max });
    expect(issues(1000).ok).toBe(true);
    expect(issues(1001)).toEqual({ ok: false, issues: ['invalidMaxLength'] });
    expect(issues(0)).toEqual({ ok: false, issues: ['invalidMaxLength'] });
  });

  it('checks Número decimals and range', () => {
    const base = { type: 'number' as const, label: 'Salario', required: true };
    expect(normalizeSenderFieldConfig({ ...base, decimals: 5 })).toEqual({
      ok: false,
      issues: ['invalidDecimals'],
    });
    expect(normalizeSenderFieldConfig({ ...base, minValue: 10, maxValue: 1 })).toEqual({
      ok: false,
      issues: ['invalidRange'],
    });
    const ok = normalizeSenderFieldConfig({ ...base, decimals: 2, minValue: 0 });
    expect(ok.ok && ok.config.decimals).toBe(2);
  });

  it('needs 2 to 20 distinct Lista options', () => {
    const list = (options: string[]) =>
      normalizeSenderFieldConfig({ type: 'dropdown', label: 'Jornada', required: true, options });
    expect(list(['Completa']).ok).toBe(false);
    expect(list(['Completa', 'Completa']).ok).toBe(false);
    expect(list(['Completa', ' ']).ok).toBe(false);
    expect(list(Array.from({ length: 21 }, (_, i) => `O${i}`)).ok).toBe(false);
    const ok = list([' Completa ', 'Parcial']);
    expect(ok.ok && ok.config.options).toEqual(['Completa', 'Parcial']);
  });

  it('stores a default value in canonical form and refuses an invalid one', () => {
    const ok = normalizeSenderFieldConfig({
      type: 'number',
      label: 'Salario',
      required: false,
      decimals: 2,
      defaultValue: '1200',
    });
    expect(ok.ok && ok.config.defaultValue).toBe('1200.00');
    expect(
      normalizeSenderFieldConfig({
        type: 'dropdown',
        label: 'Jornada',
        required: true,
        options: ['Completa', 'Parcial'],
        defaultValue: 'Nocturna',
      }),
    ).toEqual({ ok: false, issues: ['invalidDefault'] });
  });
});

describe('validateSenderValue (BR-05-11)', () => {
  const text = {
    type: 'text' as const,
    maxLength: 5,
    multiline: false,
    minValue: null,
    maxValue: null,
    decimals: null,
    options: null,
  };

  it('treats a blank value as no value', () => {
    expect(validateSenderValue(text, '  ')).toEqual({ ok: true, value: null });
    expect(validateSenderValue(text, null)).toEqual({ ok: true, value: null });
  });

  it('keeps Texto within its max length and on one line unless multi-line', () => {
    expect(validateSenderValue(text, ' Hola ')).toEqual({ ok: true, value: 'Hola' });
    expect(validateSenderValue(text, 'Hola mundo')).toEqual({ ok: false, issue: 'tooLong' });
    expect(validateSenderValue(text, 'a\nb')).toEqual({ ok: false, issue: 'lineBreak' });
    expect(validateSenderValue({ ...text, multiline: true }, 'a\nb')).toEqual({
      ok: true,
      value: 'a\nb',
    });
  });

  it('checks Número and pads it to its decimals', () => {
    const number = {
      ...text,
      type: 'number' as const,
      maxLength: null,
      decimals: 2,
      minValue: 0,
      maxValue: 5000,
    };
    expect(validateSenderValue(number, '1200')).toEqual({ ok: true, value: '1200.00' });
    expect(validateSenderValue(number, '1200.5')).toEqual({ ok: true, value: '1200.50' });
    expect(validateSenderValue(number, 'mil')).toEqual({ ok: false, issue: 'notANumber' });
    expect(validateSenderValue(number, '1,200')).toEqual({ ok: false, issue: 'notANumber' });
    expect(validateSenderValue(number, '1.005')).toEqual({ ok: false, issue: 'tooManyDecimals' });
    expect(validateSenderValue(number, '-1')).toEqual({ ok: false, issue: 'belowMinimum' });
    expect(validateSenderValue(number, '5000.01')).toEqual({ ok: false, issue: 'aboveMaximum' });
  });

  it('takes Fecha as a calendar date with no time', () => {
    const date = { ...text, type: 'date' as const, maxLength: null };
    expect(validateSenderValue(date, '2027-01-15')).toEqual({ ok: true, value: '2027-01-15' });
    expect(validateSenderValue(date, '2027-02-30')).toEqual({ ok: false, issue: 'notADate' });
    expect(validateSenderValue(date, '15/01/2027')).toEqual({ ok: false, issue: 'notADate' });
    expect(validateSenderValue(date, '2027-01-15T10:00')).toEqual({ ok: false, issue: 'notADate' });
  });

  it('takes Lista as one of its options', () => {
    const list = {
      ...text,
      type: 'dropdown' as const,
      maxLength: null,
      options: ['Completa', 'Parcial'],
    };
    expect(validateSenderValue(list, 'Parcial')).toEqual({ ok: true, value: 'Parcial' });
    expect(validateSenderValue(list, 'parcial')).toEqual({ ok: false, issue: 'notAnOption' });
  });
});

describe('formatSenderValue (FR-05-057, AC-05-16)', () => {
  it('prints Fecha as dd/mm/aaaa and Número with es-PA separators', () => {
    expect(formatSenderValue({ type: 'date', decimals: null }, '2027-01-15')).toBe('15/01/2027');
    expect(formatSenderValue({ type: 'number', decimals: 2 }, '1200.00')).toBe('1,200.00');
    expect(formatSenderValue({ type: 'number', decimals: 0 }, '1200')).toBe('1,200');
    expect(formatSenderValue({ type: 'text', decimals: null }, 'Asistente')).toBe('Asistente');
  });
});

describe('senderFieldKeyFor (FR-05-052, BR-05-10)', () => {
  it('slugs the first label like role keys', () => {
    expect(senderFieldKeyFor('Fecha de inicio')).toBe('fecha-de-inicio');
    expect(senderFieldKeyFor('Puesto', ['puesto'])).toBe('puesto-2');
    expect(senderFieldKeyFor('¿?')).toBe('dato');
  });
});

describe('validateForSend with sender fields (FR-05-054, AC-05-14)', () => {
  const draft = {
    documents: [{ id: 'd' }],
    recipients: [{ id: 'r', name: 'Carlos', email: 'carlos@example.com', type: 'signer' as const }],
    fields: [{ recipientId: 'r', type: 'signature' as const }],
    expiryDays: 30,
  };

  it('blocks sending once per empty required key', () => {
    const issues = validateForSend({
      ...draft,
      senderFields: [
        { key: 'fecha-de-inicio', label: 'Fecha de inicio', required: true, value: null },
        { key: 'fecha-de-inicio', label: 'Fecha de inicio', required: true, value: null },
        { key: 'salario', label: 'Salario', required: false, value: null },
        { key: 'puesto', label: 'Puesto', required: true, value: 'Asistente' },
      ],
    });
    expect(issues).toEqual([
      { code: 'senderFieldMissing', key: 'fecha-de-inicio', campo: 'Fecha de inicio' },
    ]);
  });

  it('BR-09-11: blocks values, names and options with characters that cannot print', () => {
    const issues = validateForSend({
      documents: [{ id: 'd1' }],
      recipients: [{ id: 'r1', name: 'Ana 😀', email: 'ana@correo.com', type: 'signer' }],
      fields: [{ recipientId: 'r1', type: 'signature' }],
      expiryDays: 30,
      senderFields: [
        { key: 'a', label: 'A', required: false, value: '😀', unprintable: ['😀'], fits: false },
        { key: 'a', label: 'A', required: false, value: '😀', unprintable: ['😀'] },
        { key: 'b', label: 'B', required: false, value: 'sí', unprintable: [] },
      ],
      unprintable: [
        { what: 'name', recipientId: 'r1', nombre: 'Ana 😀', characters: ['😀'] },
        { what: 'option', recipientId: 'r1', campo: 'Jornada', characters: ['李', '王'] },
        { what: 'option', recipientId: 'r1', campo: 'Turno', characters: [] },
      ],
    });
    expect(issues).toEqual([
      { code: 'senderValueUnprintable', key: 'a', campo: 'A', caracteres: '😀' },
      { code: 'nameUnprintable', recipientId: 'r1', nombre: 'Ana 😀', caracteres: '😀' },
      { code: 'optionUnprintable', recipientId: 'r1', campo: 'Jornada', caracteres: '李 王' },
    ]);
  });

  it('BR-09-10: blocks a value that does not fit any one of its boxes, once per key', () => {
    const puesto = { key: 'puesto', label: 'Puesto', required: false, value: 'Asistente' };
    const issues = validateForSend({
      documents: [{ id: 'd1' }],
      recipients: [{ id: 'r1', name: 'Ana', email: 'ana@correo.com', type: 'signer' }],
      fields: [{ recipientId: 'r1', type: 'signature' }],
      expiryDays: 30,
      senderFields: [
        { ...puesto, fits: true },
        { ...puesto, fits: false },
        { ...puesto, fits: false },
        { ...puesto, key: 'otro', label: null, fits: true },
      ],
    });
    expect(issues).toEqual([{ code: 'senderValueDoesNotFit', key: 'puesto', campo: 'Puesto' }]);
  });
});

describe('normalizeDropdownOptions (FR-03-023, FR-05-051)', () => {
  it('trims the options and refuses too few, blanks and repeats', () => {
    expect(normalizeDropdownOptions([' Sí ', 'No'])).toEqual(['Sí', 'No']);
    expect(normalizeDropdownOptions(['Solo una'])).toBeNull();
    expect(normalizeDropdownOptions(['A', ' '])).toBeNull();
    expect(normalizeDropdownOptions(['A', 'A '])).toBeNull();
    expect(normalizeDropdownOptions(null)).toBeNull();
  });

  it('FR-03-020: Lista is for signers too; Fecha and Número stay with the sender', () => {
    expect(SENDER_ONLY_FIELD_TYPES).toEqual(['date', 'number']);
  });
});
