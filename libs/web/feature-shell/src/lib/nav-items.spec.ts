import { describe, expect, it } from 'vitest';
import { currentNavId, navSections } from './nav-items';
import { shellModeFor } from './shell-layout';
import { pageTitle } from './title-strategy';
import { initials } from './active-organization';

const ids = (role: Parameters<typeof navSections>[0]) =>
  navSections(role).flatMap((s) => s.items.map((i) => i.id));

describe('navSections', () => {
  it('lists every envelope view with its count, then Plantillas (FR-03-061, FR-05)', () => {
    const [envelopes] = navSections('member');
    expect(envelopes.items.map((i) => [i.id, i.countKey ?? null])).toEqual([
      ['all', 'all'],
      ['needsMySignature', 'needsMySignature'],
      ['waitingForOthers', 'waitingForOthers'],
      ['drafts', 'drafts'],
      ['completed', 'completed'],
      ['expiredOrDeclined', 'expiredOrDeclined'],
      ['templates', null],
    ]);
    expect(envelopes.items[1].queryParams).toEqual({ vista: 'requieren-mi-firma' });
    expect(envelopes.items[1].urgent).toBe(true);
  });

  it('FR-02: Configuración and Marca only for the Owner and Admins', () => {
    expect(ids('member')).toContain('members');
    expect(ids('member')).not.toContain('settings');
    expect(ids('member')).not.toContain('brand');
    expect(ids('admin')).toEqual(expect.arrayContaining(['members', 'settings', 'brand']));
    expect(ids('owner')).toEqual(expect.arrayContaining(['settings', 'brand']));
    expect(ids(null)).not.toContain('settings');
  });
});

describe('currentNavId', () => {
  it('marks exactly one destination for each address', () => {
    expect(currentNavId('/', null)).toBe('all');
    expect(currentNavId('/', 'borradores')).toBe('drafts');
    expect(currentNavId('/', 'no-existe')).toBe('all');
    expect(currentNavId('/plantillas', null)).toBe('templates');
    expect(currentNavId('/organizacion/marca', null)).toBe('brand');
    expect(currentNavId('/sobres/abc', null)).toBeNull();
    expect(currentNavId('/perfil', null)).toBeNull();
  });
});

describe('shellModeFor', () => {
  it('sidebar from 1280 px, rail from 768 px, tabs below', () => {
    expect(shellModeFor(1440)).toBe('full');
    expect(shellModeFor(1280)).toBe('full');
    expect(shellModeFor(1279)).toBe('rail');
    expect(shellModeFor(768)).toBe('rail');
    expect(shellModeFor(767)).toBe('phone');
  });
});

describe('pageTitle', () => {
  it('names the page, then the brand', () => {
    expect(pageTitle('envelopes.title')).toBe('Sobres · SignaTrak');
    expect(pageTitle(undefined)).toBe('SignaTrak');
  });
});

describe('initials', () => {
  it('takes up to two words', () => {
    expect(initials('Ana María Pérez')).toBe('AM');
    expect(initials('estudio')).toBe('E');
    expect(initials('  ')).toBe('');
  });
});
