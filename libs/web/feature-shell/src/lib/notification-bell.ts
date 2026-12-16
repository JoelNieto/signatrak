import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  ElementRef,
  inject,
  input,
  signal,
} from '@angular/core';
import { RouterLink } from '@angular/router';
import { formatDateTime, formatLongDateTime, type MessageKey } from '@signatrak/shared/i18n';
import { EnvelopeLiveUpdates, NotificationInbox } from '@signatrak/web/data-access';
import type { NotificationsQuery } from '@signatrak/web/data-access';
import { ButtonDirective, IconComponent, TranslatePipe } from '@signatrak/web/ui';

type Item = NotificationsQuery['notifications'][number];

const TEXT: Record<Item['kind'], MessageKey> = {
  recipient_signed: 'notifications.item.recipientSigned',
  recipient_declined: 'notifications.item.recipientDeclined',
  envelope_completed: 'notifications.item.envelopeCompleted',
  delivery_bounced: 'notifications.item.deliveryBounced',
  expiring_soon: 'notifications.item.expiringSoon',
  expired: 'notifications.item.expired',
  webhook_disabled: 'notifications.item.webhookDisabled',
  api_key_sender_inactive: 'notifications.item.apiKeySenderInactive',
};

/** FR-08-006, FR-08-045: integration notices open Organización > Desarrolladores. */
const INTEGRATION_KINDS: ReadonlySet<Item['kind']> = new Set([
  'webhook_disabled',
  'api_key_sender_inactive',
]);

/**
 * FR-07-050, FR-07-051: the bell in the sidebar (or the phone's top bar). The count is live; opening
 * the list marks what it shows as read.
 */
@Component({
  selector: 'st-notification-bell',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ButtonDirective, IconComponent, RouterLink, TranslatePipe],
  host: {
    class: 'relative',
    '(document:click)': 'closeOnOutside($event)',
    '(document:keydown.escape)': 'open.set(false)',
  },
  template: `
    <button
      stButton
      variant="quiet"
      size="sm"
      type="button"
      class="relative"
      data-bell
      [attr.aria-expanded]="open()"
      aria-controls="st-bell-panel"
      [title]="'notifications.title' | t"
      (click)="toggle()"
    >
      <st-icon name="bell" />
      <span class="sr-only">
        {{ 'notifications.title' | t }}
        @if (unread() > 0) {
          · {{ 'notifications.unread' | t: { n: unread() } }}
        }
      </span>
      @if (unread() > 0) {
        <span
          class="absolute -top-0.5 -right-0.5 min-w-5 rounded-full bg-danger px-1 text-center text-caption text-on-brand"
          aria-hidden="true"
          data-bell-count
          >{{ unread() > 99 ? '99+' : unread() }}</span
        >
      }
    </button>
    @if (open()) {
      <div
        id="st-bell-panel"
        data-popover
        class="absolute z-30 w-80 max-w-[calc(100vw-2rem)] rounded-lg border border-line bg-surface-raised shadow-float"
        [class]="placement() === 'side' ? 'left-full top-0 ml-2' : 'right-0 top-full mt-2'"
        role="region"
        [attr.aria-label]="'notifications.title' | t"
      >
        <div class="flex items-center justify-between gap-2 border-b border-line px-4 py-3">
          <h2 class="text-label">{{ 'notifications.title' | t }}</h2>
          <button
            stButton
            variant="quiet"
            size="sm"
            type="button"
            data-mark-all
            [disabled]="items().length === 0"
            (click)="markAll()"
          >
            {{ 'notifications.markAllRead' | t }}
          </button>
        </div>
        @if (loading()) {
          <p class="px-4 py-6 text-body-sm text-ink-muted">{{ 'notifications.loading' | t }}</p>
        } @else if (items().length === 0) {
          <p class="px-4 py-6 text-body-sm text-ink-muted" data-bell-empty>
            {{ 'notifications.bell.empty' | t }}
          </p>
        } @else {
          <ul class="max-h-96 overflow-y-auto">
            @for (item of items(); track item.id) {
              <li class="border-b border-line last:border-b-0">
                <a
                  class="focus-ring flex gap-3 px-4 py-3 hover:bg-surface-sunken"
                  [routerLink]="linkOf(item)"
                  (click)="open.set(false)"
                  data-bell-item
                >
                  <span
                    class="mt-2 size-2 shrink-0 rounded-full"
                    [class.bg-brand]="wasUnread(item)"
                    aria-hidden="true"
                  ></span>
                  <span class="flex flex-col gap-0.5">
                    <span class="text-body-sm" [class.font-semibold]="wasUnread(item)">
                      {{ textOf(item).key | t: textOf(item).params }}
                    </span>
                    <span class="text-caption text-ink-muted">{{ when(item.createdAt) }}</span>
                  </span>
                </a>
              </li>
            }
          </ul>
        }
      </div>
    }
  `,
})
export class NotificationBell {
  private readonly inbox = inject(NotificationInbox);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);

  /** `side`: opens beside the sidebar; `below`: under the phone's top bar. */
  readonly placement = input<'side' | 'below'>('below');

  protected readonly unread = signal(0);
  protected readonly open = signal(false);
  protected readonly loading = signal(false);
  protected readonly items = signal<Item[]>([]);
  /** Items that were unread when the list opened keep their dot until it closes. */
  private readonly freshIds = signal<ReadonlySet<string>>(new Set());

  constructor() {
    void this.inbox
      .unreadCount()
      .then((n) => this.unread.set(n))
      .catch(() => undefined);
    inject(EnvelopeLiveUpdates).watchUnreadNotifications(
      (n) => this.unread.set(n),
      inject(DestroyRef),
    );
  }

  protected async toggle(): Promise<void> {
    if (this.open()) {
      this.open.set(false);
      return;
    }
    this.open.set(true);
    this.loading.set(true);
    try {
      const items = await this.inbox.list();
      const unreadIds = items.filter((i) => !i.readAt).map((i) => i.id);
      this.freshIds.set(new Set(unreadIds));
      this.items.set(items);
      this.loading.set(false);
      // FR-07-051: opening the list marks the shown items read.
      if (unreadIds.length > 0) this.unread.set(await this.inbox.markRead(unreadIds));
    } catch {
      this.loading.set(false);
    }
  }

  protected async markAll(): Promise<void> {
    this.unread.set(await this.inbox.markAllRead());
    this.freshIds.set(new Set());
  }

  protected wasUnread(item: Item): boolean {
    return this.freshIds().has(item.id);
  }

  protected textOf(item: Item): { key: MessageKey; params: Record<string, string> } {
    return {
      key: TEXT[item.kind],
      params: {
        titulo: item.envelopeTitle,
        firmante: item.signerName ?? '',
        correo: item.recipientEmail ?? '',
        fecha: item.expiresAt ? formatLongDateTime(item.expiresAt) : '',
        sujeto: item.subject ?? '',
      },
    };
  }

  protected linkOf(item: Item): string | string[] {
    if (INTEGRATION_KINDS.has(item.kind)) return '/organizacion/desarrolladores';
    return item.envelopeId ? ['/sobres', item.envelopeId] : '/';
  }

  protected when(value: string): string {
    return formatDateTime(value);
  }

  protected closeOnOutside(event: MouseEvent): void {
    if (this.open() && !this.host.nativeElement.contains(event.target as Node)) {
      this.open.set(false);
    }
  }
}
