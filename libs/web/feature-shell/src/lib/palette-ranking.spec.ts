import { describe, expect, it } from 'vitest';
import { normalize, rankEntries } from './palette-ranking';

const entries = [
  { label: 'Todos los sobres' },
  { label: 'Requieren mi firma', keywords: ['pendientes'] },
  { label: 'Plantillas' },
  { label: 'Configuración y marca', keywords: ['logo', 'color'] },
  { label: 'Miembros', keywords: ['equipo', 'usuarios'] },
  { label: 'Cerrar sesión', keywords: ['salir'] },
];
const labels = (q: string) => rankEntries(q, entries).map((e) => e.label);

describe('rankEntries (command palette)', () => {
  it('keeps everything, in order, for an empty query', () => {
    expect(labels('  ')).toEqual(entries.map((e) => e.label));
  });

  it('ignores accents and case', () => {
    expect(normalize('Configuración')).toBe('configuracion');
    expect(labels('CONFIGURACION')).toEqual(['Configuración y marca']);
  });

  it('puts the start of the name before the start of a word before the middle', () => {
    expect(labels('ses')[0]).toBe('Cerrar sesión');
    expect(labels('re')).toEqual(['Requieren mi firma', 'Todos los sobres', 'Cerrar sesión']);
    expect(labels('sobres')).toEqual(['Todos los sobres']);
    expect(labels('ma')).toEqual(['Configuración y marca', 'Requieren mi firma']);
    expect(labels('pla')).toEqual(['Plantillas']);
  });

  it('answers to keywords', () => {
    expect(labels('logo')).toEqual(['Configuración y marca']);
    expect(labels('salir')).toEqual(['Cerrar sesión']);
  });

  it('needs every word of the query to match', () => {
    expect(labels('mi firma')).toEqual(['Requieren mi firma']);
    expect(labels('mi plantilla')).toEqual([]);
  });

  it('accepts letters in order as a last resort', () => {
    expect(labels('cfgmarca')).toEqual(['Configuración y marca']);
  });
});
