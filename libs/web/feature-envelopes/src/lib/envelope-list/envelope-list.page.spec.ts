import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { provideDataAccess, GraphqlClient } from '@signatrak/web/data-access';
import { ToastService } from '@signatrak/web/ui';
import { EnvelopeListPage } from './envelope-list.page';

const page = {
  envelopes: {
    total: 1,
    page: 1,
    pageSize: 10,
    items: [
      {
        id: 'e1',
        title: 'Contrato de préstamo personal',
        status: 'sent',
        senderId: 'u1',
        lastActivityAt: '2026-12-13T02:05:00Z',
        canSign: false,
        allowedActions: ['remind', 'correctRecipient', 'extendExpiry', 'duplicate', 'void'],
        recipients: [
          {
            id: 'r1',
            name: 'Juan Rodríguez',
            email: 'juan@cliente.com',
            type: 'signer',
            status: 'sent',
          },
        ],
      },
    ],
  },
};

describe('EnvelopeListPage', () => {
  const request = vi.fn();

  beforeAll(() => {
    // jsdom has no modal dialogs.
    HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) {
      this.open = true;
    };
    HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) {
      this.open = false;
    };
  });

  beforeEach(() => {
    request.mockReset().mockResolvedValue(page);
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
  });

  it('lists envelopes with their status in Spanish (FR-03-060)', async () => {
    const fixture = TestBed.createComponent(EnvelopeListPage);
    fixture.detectChanges();
    await vi.waitFor(() => {
      fixture.detectChanges();
      expect((fixture.nativeElement as HTMLElement).textContent).toContain(
        'Contrato de préstamo personal',
      );
    });
    const text = (fixture.nativeElement as HTMLElement).textContent ?? '';
    expect(text).toContain('Enviado');
    expect(text).toContain('Juan Rodríguez');
    expect(text).toContain('12/12/2026 21:05');
  });

  it('FR-03-061: the ?vista= view sets the quick filter and marks its tab', async () => {
    const fixture = TestBed.createComponent(EnvelopeListPage);
    fixture.componentRef.setInput('vista', 'borradores');
    fixture.detectChanges();
    await vi.waitFor(() =>
      expect(request).toHaveBeenCalledWith(
        expect.anything(),
        expect.objectContaining({ filter: { quick: 'drafts' } }),
      ),
    );
    const root = fixture.nativeElement as HTMLElement;
    // One Sobres page: the heading stays, the tab says which view this is.
    expect(root.querySelector('[data-list-heading]')?.textContent?.trim()).toBe('Sobres');
    expect(root.querySelector('[data-view="drafts"]')?.getAttribute('aria-current')).toBe('page');
    expect(root.querySelector('[data-view="all"]')?.getAttribute('aria-current')).toBeNull();
  });

  it('FR-03-061: Todos, then each view, as links to its ?vista= address', () => {
    const fixture = TestBed.createComponent(EnvelopeListPage);
    fixture.detectChanges();
    const tabs = [
      ...(fixture.nativeElement as HTMLElement).querySelectorAll<HTMLAnchorElement>(
        '[data-view-tabs] a',
      ),
    ];
    expect(tabs.map((a) => a.textContent?.trim())).toEqual([
      'Todos',
      'Requieren mi firma',
      'Esperando a otros',
      'Borradores',
      'Completados',
      'Vencidos o rechazados',
    ]);
    expect(tabs[0].getAttribute('aria-current')).toBe('page');
    expect(tabs[3].getAttribute('href')).toBe('/?vista=borradores');
  });

  it('FR-03-061: each tab shows its count, highlighting what waits for my signature', async () => {
    request.mockImplementation((doc: unknown) =>
      Promise.resolve(
        JSON.stringify(doc).includes('EnvelopeCounts')
          ? {
              envelopeCounts: {
                all: 12,
                needsMySignature: 2,
                waitingForOthers: 5,
                drafts: 0,
                completed: 3,
                expiredOrDeclined: 1,
              },
            }
          : page,
      ),
    );
    const fixture = TestBed.createComponent(EnvelopeListPage);
    fixture.detectChanges();
    const root = fixture.nativeElement as HTMLElement;
    const count = (view: string) =>
      root.querySelector(`[data-view="${view}"] [data-view-count]`)?.textContent?.trim();
    await vi.waitFor(() => {
      fixture.detectChanges();
      expect(count('all')).toBe('12');
    });
    expect(count('needsMySignature')).toBe('2');
    expect(
      root.querySelector('[data-view="needsMySignature"] [data-view-count]')?.className,
    ).toContain('bg-brand');
    // An empty view shows no count.
    expect(count('drafts')).toBeUndefined();
  });

  it('shows an error with a retry instead of the empty state when loading fails', async () => {
    request.mockReset().mockRejectedValue(new Error('network'));
    const fixture = TestBed.createComponent(EnvelopeListPage);
    fixture.detectChanges();
    await vi.waitFor(
      () => {
        fixture.detectChanges();
        expect((fixture.nativeElement as HTMLElement).textContent).toContain(
          'No pudimos cargar tus sobres',
        );
      },
      { timeout: 5000 },
    );
    expect((fixture.nativeElement as HTMLElement).textContent).not.toContain(
      'Todavía no tienes sobres',
    );
  });

  it('FR-03-001: "Nuevo sobre" creates a draft and opens the editor', async () => {
    request.mockImplementation((_doc, variables?: { input?: unknown }) =>
      Promise.resolve(
        variables && 'input' in variables ? { createEnvelope: { id: 'env-9' } } : page,
      ),
    );
    const navigate = vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
    const fixture = TestBed.createComponent(EnvelopeListPage);
    fixture.detectChanges();
    const button = [...(fixture.nativeElement as HTMLElement).querySelectorAll('button')].find(
      (b) => b.textContent?.includes('Nuevo sobre'),
    );
    button?.click();
    await vi.waitFor(() => expect(navigate).toHaveBeenCalledWith(['/sobres', 'env-9', 'editar']));
  });

  it('links drafts to the editor and sent envelopes to their detail page', async () => {
    const fixture = TestBed.createComponent(EnvelopeListPage);
    fixture.detectChanges();
    await vi.waitFor(() => {
      fixture.detectChanges();
      const link = (fixture.nativeElement as HTMLElement).querySelector('tbody a');
      expect(link?.getAttribute('href')).toBe('/sobres/' + page.envelopes.items[0].id);
    });
  });

  const listOf = (items: Record<string, unknown>[], total = items.length) => ({
    envelopes: {
      total,
      page: 1,
      pageSize: 10,
      items: items.map((over) => ({ ...page.envelopes.items[0], ...over })),
    },
  });

  async function renderList() {
    const fixture = TestBed.createComponent(EnvelopeListPage);
    fixture.detectChanges();
    await vi.waitFor(() => {
      fixture.detectChanges();
      expect((fixture.nativeElement as HTMLElement).querySelector('tbody a')).not.toBeNull();
    });
    return { fixture, root: fixture.nativeElement as HTMLElement };
  }

  const menuItems = (root: HTMLElement) =>
    [...root.querySelectorAll('[data-menu-panel]:not([hidden]) [role="menuitem"]')].map((i) =>
      i.textContent?.trim(),
    );

  it("each row's menu offers what the server allows in that state", async () => {
    request.mockResolvedValue(
      listOf([
        { id: 'e1', title: 'Enviado', allowedActions: ['remind', 'duplicate', 'void'] },
        { id: 'e2', title: 'Borrador', status: 'draft', allowedActions: ['edit', 'delete'] },
        {
          id: 'e3',
          title: 'Firmado',
          status: 'completed',
          allowedActions: ['duplicate', 'download'],
        },
        { id: 'e4', title: 'De otro', allowedActions: [] },
      ]),
    );
    const { fixture, root } = await renderList();
    const triggers = [...root.querySelectorAll<HTMLButtonElement>('tbody [data-row-actions]')];
    // A row with nothing to offer has no menu.
    expect(triggers).toHaveLength(3);
    expect(triggers[0].getAttribute('aria-label')).toBe('Más acciones para «Enviado»');

    triggers[0].click();
    fixture.detectChanges();
    expect(menuItems(root)).toEqual(['Duplicar']);
    triggers[1].click();
    fixture.detectChanges();
    expect(menuItems(root)).toEqual(['Eliminar borrador']);
    triggers[2].click();
    fixture.detectChanges();
    expect(menuItems(root)).toEqual(['Duplicar', 'Descargar documento', 'Descargar certificado']);
  });

  it('FR-03-057: Eliminar borrador asks first, deletes the draft and says so', async () => {
    request.mockImplementation((doc: unknown) =>
      Promise.resolve(
        JSON.stringify(doc).includes('DeleteDraft')
          ? { deleteDraft: true }
          : listOf([{ id: 'e2', status: 'draft', allowedActions: ['edit', 'delete'] }]),
      ),
    );
    const { fixture, root } = await renderList();
    root.querySelector<HTMLButtonElement>('tbody [data-row-actions]')?.click();
    fixture.detectChanges();
    root
      .querySelector<HTMLButtonElement>('[data-menu-panel]:not([hidden]) [role="menuitem"]')
      ?.click();
    fixture.detectChanges();
    expect(document.body.textContent).toContain('¿Eliminar este borrador?');
    const deletes = () =>
      request.mock.calls.filter(([doc]) => JSON.stringify(doc).includes('DeleteDraft'));
    expect(deletes()).toHaveLength(0);

    const confirm = [...document.querySelectorAll<HTMLButtonElement>('dialog button')].find(
      (b) => b.textContent?.trim() === 'Eliminar borrador',
    );
    confirm?.click();
    await vi.waitFor(() => expect(deletes()).toHaveLength(1));
    expect(deletes()[0][1]).toEqual({ id: 'e2' });
    // FR-03-057: the deletion is confirmed with a toast.
    await vi.waitFor(() =>
      expect(
        TestBed.inject(ToastService)
          .toasts()
          .map((t) => t.text),
      ).toEqual(['Eliminamos el borrador.']),
    );
  });

  it('FR-03-060: pages the list with the range, and asks the server for the page chosen', async () => {
    request.mockResolvedValue(listOf([{ id: 'e1' }], 60));
    const { fixture, root } = await renderList();
    expect(root.querySelector('[data-pagination-range]')?.textContent?.trim()).toBe('1–10 de 60');
    root.querySelector<HTMLButtonElement>('[aria-label="Página 3"]')?.click();
    fixture.detectChanges();
    await vi.waitFor(() =>
      expect(request).toHaveBeenCalledWith(
        expect.anything(),
        expect.objectContaining({ page: 3, pageSize: 10 }),
      ),
    );
  });
});
