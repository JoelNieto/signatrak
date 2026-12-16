import { describe, expect, it } from 'vitest';
import { currentNavId, envelopeViewItems, navSections } from './nav-items';
import { shellModeFor } from './shell-layout';
import { pageTitle } from './title-strategy';
import { initials } from './active-organization';

const ids = (role: Parameters<typeof navSections>[0]) =>
  navSections(role).flatMap((s) => s.items.map((i) => i.id));

describe('navSections', () => {
  it('one Sobres entry, counting what waits for my signature, then Plantillas (FR-03-061)', () => {
    const [envelopes] = navSections('member');
    expect(envelopes.label).toBeNull();
    expect(envelopes.items.map((i) => i.id)).toEqual(['envelopes', 'templates']);
    expect(envelopes.items[0]).toMatchObject({
      label: 'envelopes.title',
      path: '/',
      countKey: 'needsMySignature',
      urgent: true,
    });
    expect(envelopes.items[0].queryParams).toBeUndefined();
  });

  it('FR-02: Configuración y marca only for the Owner and Admins', () => {
    expect(ids('member')).toContain('members');
    expect(ids('member')).not.toContain('settings');
    expect(ids('admin')).toEqual(expect.arrayContaining(['members', 'settings']));
    expect(ids('owner')).toContain('settings');
    expect(ids(null)).not.toContain('settings');
  });

  it('FR-08-001: Desarrolladores only for the Owner and Admins', () => {
    expect(ids('member')).not.toContain('developers');
    expect(ids('admin')).toContain('developers');
    expect(ids('owner')).toContain('developers');
  });
});

describe('envelopeViewItems', () => {
  it('FR-03-061: every view, by its ?vista= address, for the command palette', () => {
    const views = envelopeViewItems();
    expect(views.map((v) => [v.id, v.queryParams?.['vista']])).toEqual([
      ['needsMySignature', 'requieren-mi-firma'],
      ['waitingForOthers', 'esperando-a-otros'],
      ['drafts', 'borradores'],
      ['completed', 'completados'],
      ['expiredOrDeclined', 'vencidos-o-rechazados'],
    ]);
  });
});

describe('currentNavId', () => {
  it('marks exactly one destination for each address', () => {
    expect(currentNavId('/')).toBe('envelopes');
    expect(currentNavId('/sobres/abc')).toBe('envelopes');
    expect(currentNavId('/plantillas')).toBe('templates');
    expect(currentNavId('/organizacion/marca')).toBe('settings');
    expect(currentNavId('/organizacion/desarrolladores')).toBe('developers');
    expect(currentNavId('/perfil')).toBeNull();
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
