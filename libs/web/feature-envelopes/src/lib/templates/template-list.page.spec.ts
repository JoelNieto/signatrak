import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { GraphqlClient, provideDataAccess, SessionState } from '@signatrak/web/data-access';
import { TemplateListPage } from './template-list.page';

const row = (over: Record<string, unknown>) => ({
  id: 't1',
  name: 'Contrato de arriendo',
  description: null,
  shared: false,
  ownerId: 'u1',
  ownerName: 'Ana Duarte',
  updatedAt: '2026-12-13T02:05:00Z',
  timesUsed: 4,
  documentCount: 1,
  gaps: [],
  canEdit: true,
  roleSummaries: [
    { id: 'r1', key: 'arrendatario', name: 'Arrendatario', type: 'signer' },
    { id: 'r2', key: 'arrendador', name: 'Arrendador', type: 'signer' },
  ],
  ...over,
});

describe('TemplateListPage', () => {
  const request = vi.fn();

  beforeEach(() => {
    request.mockReset();
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        provideDataAccess({
          graphqlUrl: '/graphql',
          graphqlWsUrl: 'ws://test/graphql',
          restUrl: 'http://test/v1',
        }),
        { provide: GraphqlClient, useValue: { request } },
      ],
    });
    TestBed.inject(SessionState).member.set({
      id: 'u1',
      name: 'Ana Duarte',
      email: 'ana@ejemplo.com',
      twoFactorEnabled: false,
      activeOrganizationId: 'o1',
      organizations: [{ id: 'o1', name: 'Inmobiliaria', role: 'member' }],
    });
  });

  async function render(templates: unknown[]) {
    request.mockResolvedValue({ templates });
    const fixture = TestBed.createComponent(TemplateListPage);
    fixture.detectChanges();
    await vi.waitFor(() => {
      fixture.detectChanges();
      expect(fixture.nativeElement.querySelectorAll('[data-template-row]').length).toBe(
        templates.length,
      );
    });
    return fixture.nativeElement as HTMLElement;
  }

  it('FR-05-040: shows roles, owner and times used, with the actions the member has', async () => {
    const el = await render([row({})]);
    const text = el.textContent ?? '';
    expect(text).toContain('Contrato de arriendo');
    expect(text).toContain('Arrendatario, Arrendador');
    expect(text).toContain('Ana Duarte');
    for (const action of ['Usar', 'Editar', 'Duplicar', 'Compartir', 'Eliminar']) {
      expect(text).toContain(action);
    }
  });

  it('AC-05-05, AC-05-12: shared by another member, incomplete', async () => {
    const el = await render([
      row({
        ownerId: 'u2',
        ownerName: 'Beto',
        shared: true,
        canEdit: false,
        gaps: ['noSignerRole'],
      }),
    ]);
    const text = el.textContent ?? '';
    expect(text).toContain('Compartida');
    expect(text).toContain('Incompleta');
    expect(text).not.toContain('Editar');
    expect(text).not.toContain('Eliminar');
    const use = [...el.querySelectorAll('button')].find((b) => b.textContent?.trim() === 'Usar');
    expect(use?.disabled).toBe(true);
  });
});
