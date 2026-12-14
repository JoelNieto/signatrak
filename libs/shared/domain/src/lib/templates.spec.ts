import { describe, expect, it } from 'vitest';
import { isRoleKey, roleKeyFor, roleNamesForRecipients, templateGaps } from './templates';

describe('roleKeyFor (FR-05-012, BR-05-08)', () => {
  it('makes a lower-case slug without accents', () => {
    expect(roleKeyFor('Cliente')).toBe('cliente');
    expect(roleKeyFor('  Arrendador Principal ')).toBe('arrendador-principal');
    expect(roleKeyFor('Señora Pérez #2')).toBe('senora-perez-2');
    expect(roleKeyFor('***')).toBe('rol');
  });

  it('never repeats a key in the same template', () => {
    expect(roleKeyFor('Cliente', ['cliente'])).toBe('cliente-2');
    expect(roleKeyFor('Cliente', ['cliente', 'cliente-2'])).toBe('cliente-3');
  });

  it('accepts only slug keys from API clients', () => {
    expect(isRoleKey('cliente-2')).toBe(true);
    expect(isRoleKey('Cliente')).toBe(false);
    expect(isRoleKey('-cliente')).toBe(false);
    expect(isRoleKey('')).toBe(false);
  });
});

describe('templateGaps (FR-05-004)', () => {
  it('needs a document and a signer role', () => {
    expect(templateGaps({ documentCount: 0, roles: [] })).toEqual(['noDocument', 'noSignerRole']);
    expect(templateGaps({ documentCount: 1, roles: [{ type: 'cc' }] })).toEqual(['noSignerRole']);
    expect(templateGaps({ documentCount: 1, roles: [{ type: 'signer' }] })).toEqual([]);
  });
});

describe('roleNamesForRecipients (FR-05-002)', () => {
  it('numbers signers and copies separately', () => {
    expect(
      roleNamesForRecipients([{ type: 'signer' }, { type: 'cc' }, { type: 'signer' }]),
    ).toEqual(['Firmante 1', 'Copia 1', 'Firmante 2']);
  });
});
