import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { AccountSecurity } from '@signatrak/web/data-access';
import { ButtonDirective, InputDirective, TranslatePipe } from '@signatrak/web/ui';
import { problemOf, type Problem } from './profile-errors';

const MIN = 12;
const MAX = 128;

/** FR-01-032: the current password, a new one; every other session ends. */
@Component({
  selector: 'st-password-section',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ButtonDirective, InputDirective, TranslatePipe],
  template: `
    <section
      class="rounded-lg border border-line bg-surface p-5 sm:p-6"
      aria-labelledby="st-pp-title"
    >
      <h2 id="st-pp-title" class="text-heading-md">{{ 'profile.password.title' | t }}</h2>
      <form class="mt-4 flex flex-col gap-3" (submit)="change($event)" novalidate>
        <div class="flex flex-col gap-1">
          <label for="st-pp-current" class="text-label">{{ 'profile.password.current' | t }}</label>
          <input
            stInput
            id="st-pp-current"
            name="current"
            type="password"
            autocomplete="current-password"
          />
        </div>
        <div class="flex flex-col gap-1">
          <label for="st-pp-new" class="text-label">{{ 'profile.password.new' | t }}</label>
          <input
            stInput
            id="st-pp-new"
            name="next"
            type="password"
            autocomplete="new-password"
            [attr.maxlength]="max"
            aria-describedby="st-pp-hint"
          />
          <p id="st-pp-hint" class="text-caption text-ink-muted">{{ 'auth.password.hint' | t }}</p>
        </div>
        <p class="min-h-5 text-body-sm" role="status" [class.text-danger]="problem()">
          @if (problem(); as p) {
            {{ p.key | t: p.params }}
          } @else if (done()) {
            {{ 'profile.password.done' | t }}
          }
        </p>
        <div>
          <button stButton variant="secondary" type="submit" [loading]="busy()">
            {{ 'profile.password.submit' | t }}
          </button>
        </div>
      </form>
    </section>
  `,
})
export class PasswordSection {
  private readonly security = inject(AccountSecurity);
  protected readonly max = MAX;
  protected readonly busy = signal(false);
  protected readonly done = signal(false);
  protected readonly problem = signal<Problem | null>(null);

  protected async change(event: Event): Promise<void> {
    event.preventDefault();
    const form = event.target as HTMLFormElement;
    const data = new FormData(form);
    const current = String(data.get('current') ?? '');
    const next = String(data.get('next') ?? '');
    this.done.set(false);
    if (!current) {
      this.problem.set({ key: 'profile.password.wrong', params: {} });
      return;
    }
    if (next.length < MIN || next.length > MAX) {
      this.problem.set({
        key: next.length < MIN ? 'auth.password.tooShort' : 'auth.password.tooLong',
        params: {},
      });
      return;
    }
    this.busy.set(true);
    this.problem.set(null);
    try {
      await this.security.changePassword(current, next);
      form.reset();
      this.done.set(true);
    } catch (error) {
      this.problem.set(problemOf(error));
    } finally {
      this.busy.set(false);
    }
  }
}
