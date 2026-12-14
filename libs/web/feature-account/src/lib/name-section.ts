import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { AccountProfile, MemberSession } from '@signatrak/web/data-access';
import { ButtonDirective, InputDirective, TranslatePipe } from '@signatrak/web/ui';
import { problemOf, type Problem } from './profile-errors';

/** FR-01-050: the member's name. Changing the email comes with FRD-02. */
@Component({
  selector: 'st-name-section',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ButtonDirective, InputDirective, TranslatePipe],
  template: `
    <section
      class="rounded-lg border border-line bg-surface p-5 sm:p-6"
      aria-labelledby="st-pn-title"
    >
      <h2 id="st-pn-title" class="text-heading-md">{{ 'profile.name.title' | t }}</h2>
      @if (member(); as m) {
        <form class="mt-4 flex flex-col gap-2" (submit)="save($event)" novalidate>
          <label for="st-pn-name" class="text-label">{{ 'profile.name.label' | t }}</label>
          <input
            stInput
            id="st-pn-name"
            name="name"
            autocomplete="name"
            maxlength="120"
            [value]="m.name"
            [attr.aria-invalid]="problem() ? true : null"
            aria-describedby="st-pn-status"
          />
          <p class="text-body-sm text-ink-muted">
            {{ 'profile.email.label' | t }}: <span data-email>{{ m.email }}</span>
          </p>
          <p
            id="st-pn-status"
            class="min-h-5 text-body-sm"
            role="status"
            [class.text-danger]="problem()"
          >
            @if (problem(); as p) {
              {{ p.key | t: p.params }}
            } @else if (saved()) {
              {{ 'profile.saved' | t }}
            }
          </p>
          <div>
            <button stButton type="submit" [loading]="busy()">{{ 'profile.save' | t }}</button>
          </div>
        </form>
      }
    </section>
  `,
})
export class NameSection {
  private readonly profile = inject(AccountProfile);
  protected readonly member = inject(MemberSession).member;
  protected readonly busy = signal(false);
  protected readonly saved = signal(false);
  protected readonly problem = signal<Problem | null>(null);

  protected async save(event: Event): Promise<void> {
    event.preventDefault();
    const name = String(new FormData(event.target as HTMLFormElement).get('name') ?? '');
    this.busy.set(true);
    this.saved.set(false);
    this.problem.set(null);
    try {
      await this.profile.updateName(name);
      this.saved.set(true);
    } catch (error) {
      this.problem.set(problemOf(error));
    } finally {
      this.busy.set(false);
    }
  }
}
