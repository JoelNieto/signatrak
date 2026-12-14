import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { AccountProfile } from '@signatrak/web/data-access';
import { TranslatePipe } from '@signatrak/web/ui';
import { formatDateTime, isMessageKey, type MessageKey } from '@signatrak/shared/i18n';
import { describeDevice } from './device';

interface Row {
  id: string;
  label: MessageKey;
  when: string;
  ip: string | null;
  device: { navegador: string; sistema: string } | null;
}

/** FRD-01 "Events and audit": the member's own recent account activity. */
@Component({
  selector: 'st-events-section',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [TranslatePipe],
  template: `
    <section
      class="rounded-lg border border-line bg-surface p-5 sm:p-6"
      aria-labelledby="st-ev-title"
    >
      <h2 id="st-ev-title" class="text-heading-md">{{ 'profile.events.title' | t }}</h2>
      @if (failed()) {
        <p class="mt-3 text-body-sm text-danger" role="alert">{{ 'profile.loadError' | t }}</p>
      } @else {
        <ul class="mt-4 divide-y divide-line" data-events>
          @for (e of rows(); track e.id) {
            <li class="py-2">
              <p class="text-body-sm">{{ e.label | t }}</p>
              <p class="text-caption text-ink-muted">
                {{ e.when }}
                @if (e.device; as d) {
                  · {{ 'profile.sessions.device' | t: d }}
                }
                @if (e.ip) {
                  · {{ 'profile.sessions.ip' | t: { ip: e.ip } }}
                }
              </p>
            </li>
          } @empty {
            <li class="py-2 text-body-sm text-ink-muted">{{ 'profile.events.empty' | t }}</li>
          }
        </ul>
      }
    </section>
  `,
})
export class EventsSection {
  private readonly profile = inject(AccountProfile);
  protected readonly rows = signal<Row[]>([]);
  protected readonly failed = signal(false);

  constructor() {
    void this.load();
  }

  private async load(): Promise<void> {
    try {
      const events = await this.profile.securityEvents();
      this.rows.set(
        events.map((e) => {
          const key = `securityEvent.${e.type}`;
          return {
            id: e.id,
            label: isMessageKey(key) ? key : 'securityEvent.other',
            when: formatDateTime(e.occurredAt),
            ip: e.ip ?? null,
            device: describeDevice(e.userAgent ?? null),
          };
        }),
      );
    } catch {
      this.failed.set(true);
    }
  }
}
