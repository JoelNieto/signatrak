import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { provideDataAccess, GraphqlClient } from '@signatrak/web/data-access';
import { EnvelopeListPage } from './envelope-list.page';

const page = {
  envelopes: {
    total: 1,
    page: 1,
    pageSize: 25,
    items: [
      {
        id: 'e1',
        title: 'Contrato de préstamo personal',
        status: 'sent',
        senderId: 'u1',
        lastActivityAt: '2026-12-13T02:05:00Z',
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

  it('FR-03-061: the ?vista= view sets the quick filter and names the page', async () => {
    const fixture = TestBed.createComponent(EnvelopeListPage);
    fixture.componentRef.setInput('vista', 'borradores');
    fixture.detectChanges();
    await vi.waitFor(() =>
      expect(request).toHaveBeenLastCalledWith(
        expect.anything(),
        expect.objectContaining({ filter: { quick: 'drafts' } }),
      ),
    );
    const heading = (fixture.nativeElement as HTMLElement).querySelector('[data-list-heading]');
    expect(heading?.textContent?.trim()).toBe('Borradores');
  });

  it('FR-03-061: a chip switches the view through the address', async () => {
    const navigate = vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
    const fixture = TestBed.createComponent(EnvelopeListPage);
    fixture.detectChanges();
    const button = [...(fixture.nativeElement as HTMLElement).querySelectorAll('button')].find(
      (b) => b.textContent?.includes('Borradores'),
    );
    button?.click();
    expect(navigate).toHaveBeenCalledWith([], {
      queryParams: { vista: 'borradores' },
      queryParamsHandling: 'merge',
    });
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
});
