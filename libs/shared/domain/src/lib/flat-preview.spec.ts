import { describe, expect, it } from 'vitest';
import { previewSample, type PreviewFieldInput } from './flat-preview';

const base: PreviewFieldInput = {
  type: 'text',
  filledBy: 'signer',
  label: null,
  key: null,
  options: null,
  value: null,
  defaultValue: null,
  decimals: null,
  multiline: false,
  signerName: 'Ana Pérez',
};
// 15:00 UTC on 16 Dec is 10:00 in Panama.
const today = new Date('2026-12-16T15:00:00Z');
const sample = (over: Partial<PreviewFieldInput>) => previewSample({ ...base, ...over }, today);

describe('previewSample (FR-03-028)', () => {
  it('signer fields: a sample signature or initials, a tick, the name and today', () => {
    expect(sample({ type: 'signature' })).toEqual({ kind: 'image', signature: 'signature' });
    expect(sample({ type: 'initials' })).toEqual({ kind: 'image', signature: 'initials' });
    expect(sample({ type: 'checkbox' })).toEqual({ kind: 'check' });
    expect(sample({ type: 'name' })).toMatchObject({ text: 'Ana Pérez' });
    expect(sample({ type: 'date_signed' })).toMatchObject({ text: '16/12/2026' });
  });

  it('signer Texto prints its label; Lista its first option', () => {
    expect(sample({ type: 'text', label: 'Cargo' })).toMatchObject({ text: 'Cargo' });
    expect(sample({ type: 'text' })).toMatchObject({ text: 'Texto' });
    expect(
      sample({ type: 'dropdown', label: 'Jornada', options: ['Completa', 'Media'] }),
    ).toMatchObject({
      text: 'Completa',
    });
  });

  it('sender fields print their value as sealed (FR-05-057), else a default or a sample', () => {
    const sender = { filledBy: 'sender' as const, key: 'salario' };
    expect(sample({ ...sender, type: 'number', decimals: 2, value: '1200' })).toMatchObject({
      text: '1,200.00',
    });
    expect(sample({ ...sender, type: 'number', decimals: 2 })).toMatchObject({ text: '1,234.00' });
    expect(sample({ ...sender, type: 'date', value: '2027-01-05' })).toMatchObject({
      text: '05/01/2027',
    });
    expect(sample({ ...sender, type: 'date' })).toMatchObject({ text: '16/12/2026' });
    expect(sample({ ...sender, type: 'text', defaultValue: 'Panamá' })).toMatchObject({
      text: 'Panamá',
    });
    expect(sample({ ...sender, type: 'text', label: 'Dirección', multiline: true })).toEqual({
      kind: 'text',
      text: 'Dirección',
      multiline: true,
    });
  });
});
