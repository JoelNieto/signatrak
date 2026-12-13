import {
  ChangeDetectionStrategy,
  Component,
  computed,
  DestroyRef,
  effect,
  inject,
  input,
  output,
  signal,
} from '@angular/core';
import { ButtonDirective, InputDirective, TranslatePipe } from '@signatrak/web/ui';
import { normalizeVerificationCode } from '@signatrak/shared/domain';
import type { Message } from '../signing-messages';

/**
 * Verificar (FR-04-010, FR-04-011, FR-04-013): one field that takes a pasted
 * code and the phone's one-time-code autofill; "Reenviar código" after 60 s
 * (BR-04-02).
 */
@Component({
  selector: 'st-verify-step',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ButtonDirective, InputDirective, TranslatePipe],
  template: `
    <h1 class="text-heading-md outline-none" tabindex="-1" data-step-heading>
      {{ 'sign.step.verify' | t }}
    </h1>
    @if (destination(); as destino) {
      <p class="mt-3 text-body" role="status">
        {{ 'sign.codeSent' | t: { destino } }}
      </p>
    }
    <form class="mt-5 flex flex-col gap-2" (submit)="submit($event)" novalidate>
      <label for="st-otp" class="text-label">{{ 'sign.codeLabel' | t }}</label>
      <input
        stInput
        id="st-otp"
        name="code"
        class="max-w-56 text-heading-md tracking-widest"
        inputmode="numeric"
        autocomplete="one-time-code"
        maxlength="9"
        aria-describedby="st-otp-hint st-otp-error"
        [attr.aria-invalid]="error() ? true : null"
        [value]="code()"
        (input)="code.set($any($event.target).value)"
      />
      <p id="st-otp-hint" class="text-caption text-ink-muted">{{ 'sign.codeHint' | t }}</p>
      <p id="st-otp-error" class="min-h-5 text-body-sm text-danger" role="alert">
        @if (shownError(); as e) {
          {{ e.key | t: e.params }}
        }
      </p>
      <div class="mt-2 flex flex-col gap-3 sm:flex-row sm:items-center">
        <button stButton size="lg" type="submit" [loading]="busy()">
          {{ 'sign.verify' | t }}
        </button>
        <button
          stButton
          variant="quiet"
          size="lg"
          type="button"
          [disabled]="wait() > 0 || resending()"
          (click)="resend.emit()"
        >
          {{ 'sign.resend' | t }}
        </button>
      </div>
      @if (wait() > 0) {
        <p class="text-caption text-ink-muted">{{ 'sign.resendIn' | t: { s: wait() } }}</p>
      }
    </form>
  `,
})
export class VerifyStep {
  readonly destination = input<string | null>(null);
  /** Seconds until "Reenviar código" is available (BR-04-02). */
  readonly resendInSeconds = input(0);
  readonly busy = input(false);
  readonly resending = input(false);
  readonly error = input<Message | null>(null);
  readonly verify = output<string>();
  readonly resend = output<void>();

  protected readonly code = signal('');
  private readonly localError = signal<Message | null>(null);
  protected readonly shownError = computed(() => this.localError() ?? this.error());
  protected readonly wait = signal(0);

  constructor() {
    const timer = setInterval(() => this.wait.update((s) => Math.max(0, s - 1)), 1000);
    inject(DestroyRef).onDestroy(() => clearInterval(timer));
    effect(() => this.wait.set(this.resendInSeconds()));
    effect(() => {
      // A new error from the server replaces the local one.
      if (this.error()) this.localError.set(null);
    });
  }

  protected submit(event: Event): void {
    event.preventDefault();
    const code = normalizeVerificationCode(this.code());
    if (!code) {
      this.localError.set({ key: 'sign.codeRequired' });
      return;
    }
    this.localError.set(null);
    this.verify.emit(code);
  }
}
