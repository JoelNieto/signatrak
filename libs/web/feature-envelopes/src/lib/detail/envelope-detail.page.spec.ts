import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  EnvelopeLiveUpdates,
  GraphqlClient,
  MemberSigning,
  provideDataAccess,
} from '@signatrak/web/data-access';
import { Router } from '@angular/router';
import { EnvelopeDetailPage } from './envelope-detail.page';

const envelope = {
  id: 'e1',
  title: 'Contrato de arrendamiento',
  subject: null,
  message: null,
  status: 'sent',
  senderId: 'u1',
  routingEnabled: true,
  expiryDays: 30,
  expiresAt: '2027-01-12T04:59:59Z',
  reminderEnabled: true,
  reminderIntervalDays: 3,
  sentAt: '2026-12-13T02:05:00Z',
  completedAt: null,
  voidedAt: null,
  voidReason: null,
  lastActivityAt: '2026-12-13T02:05:00Z',
  sourceTemplateId: null as string | null,
  sourceTemplateName: 'Contrato de arriendo' as string | null,
  draftDeletesAt: null,
  canSign: false,
  allowedActions: ['remind', 'correctRecipient', 'extendExpiry', 'void', 'duplicate'],
  sendIssues: [],
  documents: [],
  fields: [],
  recipients: [
    {
      id: 'r1',
      type: 'signer',
      name: 'Ana Pérez',
      email: 'ana@cliente.com',
      phone: null,
      routingOrder: 1,
      verificationMethod: 'none',
      status: 'signed',
      colour: 'a',
      sentAt: '2026-12-13T02:05:00Z',
      viewedAt: '2026-12-13T02:10:00Z',
      signedAt: '2026-12-13T02:12:00Z',
      declinedAt: null,
      declineReason: null,
      lastReminderAt: null,
      deliveryStatus: 'delivered',
    },
    {
      id: 'r2',
      type: 'signer',
      name: 'Luis Gómez',
      email: 'luis@cliente.com',
      phone: null,
      routingOrder: 2,
      verificationMethod: 'none',
      status: 'sent',
      colour: 'b',
      sentAt: '2026-12-13T02:12:00Z',
      viewedAt: null,
      signedAt: null,
      declinedAt: null,
      declineReason: null,
      lastReminderAt: null,
      deliveryStatus: null,
    },
  ],
  auditTrail: [
    {
      id: 'a1',
      type: 'envelope.sent',
      occurredAt: '2026-12-13T02:05:00Z',
      actorKind: 'member',
      actorName: 'Marta Ríos',
      ip: '190.0.0.10',
      userAgent: 'Mozilla/5.0 (Macintosh)',
      recipientId: null,
    },
    {
      id: 'a2',
      type: 'recipient.signed',
      occurredAt: '2026-12-13T02:12:00Z',
      actorKind: 'signer',
      actorName: null,
      ip: '200.1.2.3',
      userAgent: 'Mozilla/5.0 (Android)',
      recipientId: 'r1',
    },
  ],
  auditChainValid: true,
  sealing: { status: 'notApplicable', sealedAt: null, verificationCode: null },
};

describe('EnvelopeDetailPage', () => {
  const request = vi.fn();
  const startSigning = vi.fn();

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
    request
      .mockReset()
      .mockImplementation((_doc, variables?: Record<string, unknown>) =>
        Promise.resolve(
          variables && 'reason' in variables ? { voidEnvelope: { id: 'e1' } } : { envelope },
        ),
      );
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        provideDataAccess({
          graphqlUrl: '/graphql',
          graphqlWsUrl: 'ws://test/graphql',
          restUrl: 'http://test/v1',
        }),
        { provide: GraphqlClient, useValue: { request } },
        { provide: EnvelopeLiveUpdates, useValue: { watch: vi.fn() } },
        { provide: MemberSigning, useValue: { start: startSigning } },
      ],
    });
  });

  async function render() {
    const fixture = TestBed.createComponent(EnvelopeDetailPage);
    fixture.componentRef.setInput('id', 'e1');
    fixture.detectChanges();
    await vi.waitFor(() => {
      fixture.detectChanges();
      expect((fixture.nativeElement as HTMLElement).textContent).toContain(envelope.title);
    });
    return fixture;
  }

  it('FR-03-050: shows each recipient with their progress and the audit trail', async () => {
    const fixture = await render();
    const text = (fixture.nativeElement as HTMLElement).textContent ?? '';
    expect(text).toContain('Ana Pérez');
    expect(text).toContain('Luis Gómez');
    expect(text).toContain('Firmado');
    expect(TestBed.inject(EnvelopeLiveUpdates).watch).toHaveBeenCalledWith('e1', expect.anything());
  });

  it('AC-05-03: names a deleted template as plain text, and offers Guardar como plantilla', async () => {
    const fixture = await render();
    const host = fixture.nativeElement as HTMLElement;
    const source = host.querySelector('[data-source-template]');
    expect(source?.textContent?.replace(/\s+/g, ' ').trim()).toBe(
      'Creado desde la plantilla Contrato de arriendo',
    );
    expect(source?.querySelector('a')).toBeNull();
    expect(host.querySelector('[data-save-template]')).not.toBeNull();
  });

  it('FR-06-004: lists the audit trail newest first with actor, UTC time, IP and device', async () => {
    const fixture = await render();
    const host = fixture.nativeElement as HTMLElement;
    const events = [...host.querySelectorAll('[data-audit-event]')].map(
      (li) => li.textContent ?? '',
    );
    expect(events).toHaveLength(2);
    expect(events[0]).toContain('Documento firmado');
    expect(events[0]).toContain('Ana Pérez');
    expect(events[0]).toContain('13/12/2026 02:12 UTC');
    expect(events[0]).toContain('IP 200.1.2.3');
    expect(events[1]).toContain('Marta Ríos');
    expect(events[1]).toContain('12/12/2026 21:05');
    expect(host.textContent).toContain('Registro íntegro');
  });

  it('BR-03-09: offers Recordar only to signers who have not finished', async () => {
    const fixture = await render();
    const items = [...(fixture.nativeElement as HTMLElement).querySelectorAll('li')];
    const ana = items.find((li) => li.textContent?.includes('Ana Pérez'));
    const luis = items.find((li) => li.textContent?.includes('Luis Gómez'));
    expect(ana?.textContent).not.toContain('Recordar');
    expect(luis?.textContent).toContain('Recordar');
  });

  it('FR-03-052: disables Recordar for an hour after the last reminder', async () => {
    const recent = new Date(Date.now() - 10 * 60_000).toISOString();
    const withReminder = {
      ...envelope,
      recipients: envelope.recipients.map((r) =>
        r.id === 'r2' ? { ...r, lastReminderAt: recent } : r,
      ),
    };
    request.mockReset().mockResolvedValue({ envelope: withReminder });
    const fixture = await render();
    const luis = [...(fixture.nativeElement as HTMLElement).querySelectorAll('li')].find((li) =>
      li.textContent?.includes('Luis Gómez'),
    );
    const button = [...(luis?.querySelectorAll('button') ?? [])].find((b) =>
      b.textContent?.includes('Recordar'),
    );
    expect(button?.disabled).toBe(true);
    expect(luis?.textContent).toContain('Puedes volver a recordar desde las');
  });

  it('FR-07-021, FR-07-022: shows whether each request arrived, and a bounce next to Corregir', async () => {
    const bounced = {
      ...envelope,
      recipients: envelope.recipients.map((r) =>
        r.id === 'r2' ? { ...r, deliveryStatus: 'bounced' } : r,
      ),
    };
    request.mockReset().mockResolvedValue({ envelope: bounced });
    const fixture = await render();
    const items = [...(fixture.nativeElement as HTMLElement).querySelectorAll('li')];
    const ana = items.find((li) => li.textContent?.includes('Ana Pérez'));
    const luis = items.find((li) => li.textContent?.includes('Luis Gómez'));
    expect(ana?.textContent).toContain('Correo entregado');
    expect(luis?.textContent).toContain('Correo rebotado');
    expect(luis?.textContent).toContain('Corregir');
  });

  it('BR-03-11: voids with the reason given', async () => {
    const fixture = await render();
    const root = fixture.nativeElement as HTMLElement;
    [...root.querySelectorAll('button')].find((b) => b.textContent?.includes('Anular'))?.click();
    fixture.detectChanges();
    const textarea = root.querySelector('textarea[name="reason"]') as HTMLTextAreaElement;
    textarea.value = 'El cliente pidió cambios';
    textarea.closest('form')?.dispatchEvent(new Event('submit', { cancelable: true }));
    await vi.waitFor(() =>
      expect(request).toHaveBeenCalledWith(expect.anything(), {
        id: 'e1',
        reason: 'El cliente pidió cambios',
      }),
    );
  });

  it('FR-03-064: a member who must sign sees "Firmar", which opens their ceremony (FR-04-004)', async () => {
    const base = request.getMockImplementation();
    request.mockImplementation((doc, variables) =>
      Promise.resolve(base?.(doc, variables)).then((r) =>
        r && 'envelope' in r ? { envelope: { ...envelope, canSign: true } } : r,
      ),
    );
    startSigning.mockResolvedValue({ token: 'tok.1.sig', verified: true });
    const fixture = await render();
    const navigate = vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
    const button = [...(fixture.nativeElement as HTMLElement).querySelectorAll('button')].find(
      (b) => b.textContent?.trim() === 'Firmar',
    );
    expect(button).toBeDefined();
    button?.click();
    await vi.waitFor(() => expect(navigate).toHaveBeenCalledWith(['/firmar', 'tok.1.sig']));
    expect(startSigning).toHaveBeenCalledWith('e1');
  });

  it('FR-03-064: no "Firmar" when the member has nothing to sign', async () => {
    const fixture = await render();
    const labels = [...(fixture.nativeElement as HTMLElement).querySelectorAll('button')].map((b) =>
      b.textContent?.trim(),
    );
    expect(labels).not.toContain('Firmar');
  });

  function withEnvelope(patch: Record<string, unknown>) {
    const base = request.getMockImplementation();
    request.mockImplementation((doc, variables) =>
      variables && 'part' in variables
        ? Promise.resolve({ sealedDownloadUrl: `https://files.test/${String(variables['part'])}` })
        : Promise.resolve(base?.(doc, variables)).then((r) =>
            r && 'envelope' in r ? { envelope: { ...envelope, ...patch } } : r,
          ),
    );
  }

  it('AC-06-11: a sealed envelope shows "Sellado el", the code and three downloads', async () => {
    withEnvelope({
      status: 'completed',
      completedAt: '2026-12-13T03:00:00Z',
      allowedActions: ['duplicate'],
      sealing: {
        status: 'sealed',
        sealedAt: '2026-12-13T03:01:00Z',
        verificationCode: '7K2M-9QXD-4TPA',
      },
    });
    const fixture = await render();
    const root = fixture.nativeElement as HTMLElement;
    expect(root.querySelector('[data-sealed]')?.textContent).toContain('Sellado el');
    expect(root.textContent).toContain('Código de verificación: 7K2M-9QXD-4TPA');
    const labels = [...root.querySelectorAll('button')].map((b) => b.textContent?.trim());
    expect(labels).toEqual(
      expect.arrayContaining([
        'Descargar documento',
        'Descargar certificado',
        'Descargar todo (ZIP)',
      ]),
    );
    const assign = vi
      .spyOn(fixture.componentInstance as unknown as { openUrl(url: string): void }, 'openUrl')
      .mockImplementation(() => undefined);
    [...root.querySelectorAll('button')]
      .find((b) => b.textContent?.trim() === 'Descargar certificado')
      ?.click();
    await vi.waitFor(() => expect(assign).toHaveBeenCalledWith('https://files.test/certificate'));
    expect(request).toHaveBeenCalledWith(expect.anything(), {
      envelopeId: 'e1',
      part: 'certificate',
    });
  });

  it('FR-06-042: a completed envelope still sealing shows "Sellando…" and no downloads', async () => {
    withEnvelope({
      status: 'completed',
      completedAt: '2026-12-13T03:00:00Z',
      allowedActions: ['duplicate'],
      sealing: { status: 'sealing', sealedAt: null, verificationCode: null },
    });
    const fixture = await render();
    const root = fixture.nativeElement as HTMLElement;
    expect(root.textContent).toContain('Sellando…');
    const labels = [...root.querySelectorAll('button')].map((b) => b.textContent?.trim());
    expect(labels).not.toContain('Descargar documento');
  });

  describe('Exportar CSV (FR-06-006)', () => {
    afterEach(() => vi.unstubAllGlobals());

    async function clickExport(response: Response) {
      const fetchMock = vi.fn().mockResolvedValue(response);
      vi.stubGlobal('fetch', fetchMock);
      const fixture = await render();
      const page = fixture.componentInstance as unknown as { saveFile(n: string, f: Blob): void };
      const save = vi.spyOn(page, 'saveFile').mockImplementation(() => undefined);
      const root = fixture.nativeElement as HTMLElement;
      root.querySelector<HTMLButtonElement>('[data-export-audit]')?.click();
      return { fixture, root, save, fetchMock };
    }

    it('saves the file under the name the server gives it', async () => {
      const name = encodeURIComponent('Contrato (auditoría).csv');
      const { save, fetchMock } = await clickExport(
        new Response('N.º', {
          headers: { 'content-disposition': `attachment; filename*=UTF-8''${name}` },
        }),
      );
      await vi.waitFor(() =>
        expect(save).toHaveBeenCalledWith('Contrato (auditoría).csv', expect.anything()),
      );
      expect(fetchMock).toHaveBeenCalledWith('http://test/v1/envelopes/e1/audit.csv', {
        credentials: 'include',
      });
    });

    it('says so when the export fails, and saves nothing', async () => {
      const { fixture, root, save } = await clickExport(new Response('{}', { status: 403 }));
      await vi.waitFor(() => {
        fixture.detectChanges();
        expect(root.querySelector('[role="alert"]')).not.toBeNull();
      });
      expect(save).not.toHaveBeenCalled();
    });

    it('is not offered to someone who cannot see the trail (XR-04)', async () => {
      request.mockReset().mockResolvedValue({
        envelope: { ...envelope, auditTrail: [], auditChainValid: null },
      });
      const root = (await render()).nativeElement as HTMLElement;
      expect(root.querySelector('[data-export-audit]')).toBeNull();
    });
  });
});
