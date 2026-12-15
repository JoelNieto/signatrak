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
        Math.min(templates.length, 20),
      );
    });
    return { el: fixture.nativeElement as HTMLElement, fixture };
  }

  it('FR-05-040: shows roles, owner and times used, with the actions the member has', async () => {
    const { el } = await render([row({})]);
    const text = el.textContent ?? '';
    expect(text).toContain('Contrato de arriendo');
    expect(text).toContain('Arrendatario, Arrendador');
    expect(text).toContain('Ana Duarte');
    for (const action of ['Usar', 'Editar', 'Duplicar', 'Compartir', 'Eliminar']) {
      expect(text).toContain(action);
    }
  });

  it('AC-05-05, AC-05-12: shared by another member, incomplete', async () => {
    const { el } = await render([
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

  it("pages the list by 20, and the actions sit in each row's menu", async () => {
    const many = Array.from({ length: 45 }, (_, i) =>
      row({ id: `t${i + 1}`, name: `Plantilla ${i + 1}` }),
    );
    const { el, fixture } = await render(many);
    expect(el.querySelector('[data-pagination-range]')?.textContent?.trim()).toBe('1–20 de 45');
    expect(el.querySelectorAll('[data-row-actions]')).toHaveLength(20);

    const trigger = el.querySelector<HTMLButtonElement>('[data-row-actions]') as HTMLButtonElement;
    expect(trigger.getAttribute('aria-label')).toBe('Más acciones para «Plantilla 1»');
    trigger.click();
    fixture.detectChanges();
    const items = [...el.querySelectorAll('[data-menu-panel]:not([hidden]) [role="menuitem"]')];
    expect(items.map((i) => i.textContent?.trim())).toEqual([
      'Editar',
      'Duplicar',
      'Compartir',
      'Eliminar',
    ]);

    el.querySelector<HTMLButtonElement>('[aria-label="Página 3"]')?.click();
    fixture.detectChanges();
    expect(el.querySelectorAll('[data-template-row]')).toHaveLength(5);
    expect(el.querySelector('[data-pagination-range]')?.textContent?.trim()).toBe('41–45 de 45');
  });
});
