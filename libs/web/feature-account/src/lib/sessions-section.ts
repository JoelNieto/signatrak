import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { AccountSecurity, type ActiveSession } from '@signatrak/web/data-access';
import { ButtonDirective, TranslatePipe } from '@signatrak/web/ui';
import { formatDateTime } from '@signatrak/shared/i18n';
import { describeDevice } from './device';
import { problemOf, type Problem } from './profile-errors';

interface Row extends ActiveSession {
  current: boolean;
  device: { navegador: string; sistema: string } | null;
}

/**
 * FR-01-014: the member's sessions, with device, IP, sign-in time and last
 * activity; end any other one, or all of them but this one. The place is
 * shown as the IP for now (no geolocation service yet).
 */
@Component({
  selector: 'st-sessions-section',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ButtonDirective, TranslatePipe],
  template: `
    <section
      class="rounded-lg border border-line bg-surface p-5 sm:p-6"
      aria-labelledby="st-ss-title"
    >
      <div class="flex flex-wrap items-center justify-between gap-3">
        <h2 id="st-ss-title" class="text-heading-md">{{ 'profile.sessions.title' | t }}</h2>
        @if (rows().length > 1) {
          <button
            stButton
            variant="secondary"
            size="sm"
            type="button"
            [loading]="busy()"
            (click)="endOthers()"
          >
            {{ 'profile.sessions.endOthers' | t }}
          </button>
        }
      </div>
      @if (problem(); as p) {
        <p class="mt-3 text-body-sm text-danger" role="alert">{{ p.key | t: p.params }}</p>
      }
      <ul class="mt-4 divide-y divide-line" data-sessions>
        @for (s of rows(); track s.id) {
          <li class="flex items-start justify-between gap-3 py-3">
            <div>
              <p class="text-label">
                @if (s.device; as d) {
                  {{ 'profile.sessions.device' | t: d }}
                } @else {
                  {{ 'profile.sessions.unknownDevice' | t }}
                }
                @if (s.current) {
                  <span
                    class="ml-2 rounded-sm bg-brand-subtle px-1.5 py-0.5 text-caption text-brand"
                  >
                    {{ 'profile.sessions.current' | t }}
                  </span>
                }
              </p>
              <p class="text-caption text-ink-muted">
                {{
                  'profile.sessions.detail'
                    | t: { inicio: when(s.createdAt), actividad: when(s.updatedAt) }
                }}
                @if (s.ipAddress) {
                  · {{ 'profile.sessions.ip' | t: { ip: s.ipAddress } }}
                }
              </p>
            </div>
            @if (!s.current) {
              <button stButton variant="quiet" size="sm" type="button" (click)="end(s)">
                {{ 'profile.sessions.end' | t }}
              </button>
            }
          </li>
        }
      </ul>
    </section>
  `,
})
export class SessionsSection {
  private readonly security = inject(AccountSecurity);
  protected readonly rows = signal<Row[]>([]);
  protected readonly busy = signal(false);
  protected readonly problem = signal<Problem | null>(null);

  constructor() {
    void this.load();
  }

  protected when(value: string): string {
    return formatDateTime(value);
  }

  protected async end(session: Row): Promise<void> {
    await this.act(() => this.security.revokeSession(session.token));
  }

  protected async endOthers(): Promise<void> {
    await this.act(() => this.security.revokeOtherSessions());
  }

  private async act(work: () => Promise<unknown>): Promise<void> {
    this.busy.set(true);
    this.problem.set(null);
    try {
      await work();
      await this.load();
    } catch (error) {
      this.problem.set(problemOf(error));
    } finally {
      this.busy.set(false);
    }
  }

  private async load(): Promise<void> {
    try {
      const [sessions, current] = await Promise.all([
        this.security.listSessions(),
        this.security.currentSessionToken(),
      ]);
      this.rows.set(
        [...sessions]
          .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
          .map((s) => ({ ...s, current: s.token === current, device: describeDevice(s.userAgent) }))
          .sort((a, b) => Number(b.current) - Number(a.current)),
      );
    } catch {
      this.problem.set({ key: 'profile.loadError', params: {} });
    }
  }
}
