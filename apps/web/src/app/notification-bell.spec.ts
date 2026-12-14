import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { describe, expect, it, vi } from 'vitest';
import { EnvelopeLiveUpdates, NotificationInbox } from '@signatrak/web/data-access';
import { NotificationBell } from './notification-bell';

const settle = () => new Promise((resolve) => setTimeout(resolve));

function item(id: string, kind: string, readAt: string | null = null) {
  return {
    id,
    kind,
    envelopeId: `env-${id}`,
    envelopeTitle: 'Contrato de arriendo',
    signerName: 'Luis Gómez',
    recipientEmail: 'b@noexiste.pa',
    expiresAt: null,
    readAt,
    createdAt: '2026-12-15T15:00:00.000Z',
  };
}

describe('NotificationBell (FR-07-050, FR-07-051)', () => {
  async function setUp(items: ReturnType<typeof item>[]) {
    let push: (n: number) => void = () => undefined;
    const inbox = {
      unreadCount: vi.fn().mockResolvedValue(items.filter((i) => !i.readAt).length),
      list: vi.fn().mockResolvedValue(items),
      markRead: vi.fn().mockResolvedValue(0),
      markAllRead: vi.fn().mockResolvedValue(0),
    };
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        { provide: NotificationInbox, useValue: inbox },
        {
          provide: EnvelopeLiveUpdates,
          useValue: { watchUnreadNotifications: (cb: (n: number) => void) => (push = cb) },
        },
      ],
    });
    const fixture = TestBed.createComponent(NotificationBell);
    fixture.detectChanges();
    await settle();
    fixture.detectChanges();
    const root = fixture.nativeElement as HTMLElement;
    const render = async () => {
      await settle();
      fixture.detectChanges();
      await fixture.whenStable();
      fixture.detectChanges();
    };
    return { root, inbox, render, push: (n: number) => push(n) };
  }

  it('shows the unread count, live', async () => {
    const { root, render, push } = await setUp([item('a', 'recipient_signed')]);
    expect(root.querySelector('[data-bell-count]')?.textContent?.trim()).toBe('1');
    push(4);
    await render();
    expect(root.querySelector('[data-bell-count]')?.textContent?.trim()).toBe('4');
  });

  it('opening the list shows each item with its envelope link and marks the unread ones read', async () => {
    const { root, inbox, render } = await setUp([
      item('a', 'recipient_signed'),
      item('b', 'delivery_bounced'),
      item('c', 'expired', '2026-12-14T00:00:00.000Z'),
    ]);
    root.querySelector<HTMLButtonElement>('[data-bell]')?.click();
    await render();
    const links = [...root.querySelectorAll<HTMLAnchorElement>('[data-bell-item]')];
    expect(links.map((a) => a.textContent?.replace(/\s+/g, ' ').trim().split(' 15/')[0])).toEqual([
      'Luis Gómez firmó "Contrato de arriendo".',
      'No pudimos entregar "Contrato de arriendo" a b@noexiste.pa.',
      '"Contrato de arriendo" venció.',
    ]);
    expect(links[0].getAttribute('href')).toBe('/sobres/env-a');
    expect(inbox.markRead).toHaveBeenCalledWith(['a', 'b']);
    expect(root.querySelector('[data-bell-count]')).toBeNull();
  });

  it('says when there is nothing new, and "Marcar todo como leído" clears the count', async () => {
    const empty = await setUp([]);
    empty.root.querySelector<HTMLButtonElement>('[data-bell]')?.click();
    await empty.render();
    expect(empty.root.querySelector('[data-bell-empty]')?.textContent).toContain(
      'No tienes notificaciones nuevas.',
    );
    TestBed.resetTestingModule();

    const { root, inbox, render } = await setUp([item('a', 'recipient_signed')]);
    inbox.markRead.mockResolvedValue(1);
    root.querySelector<HTMLButtonElement>('[data-bell]')?.click();
    await render();
    root.querySelector<HTMLButtonElement>('[data-mark-all]')?.click();
    await render();
    expect(inbox.markAllRead).toHaveBeenCalled();
    expect(root.querySelector('[data-bell-count]')).toBeNull();
  });
});
