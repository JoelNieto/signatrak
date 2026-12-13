import {
  afterNextRender,
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  computed,
  effect,
  inject,
  Injector,
  input,
  signal,
} from '@angular/core';
import { TranslatePipe } from '@signatrak/web/ui';
import { SigningApi, SigningApiError, type LinkSummary, type SignerEnvelope } from './signing-api';
import { errorMessage, linkMessage, type Message } from './signing-messages';
import { StepIndicator, type CeremonyStep } from './steps/step-indicator';
import { WelcomeStep } from './steps/welcome.step';
import { VerifyStep } from './steps/verify.step';
import { ConsentStep } from './steps/consent.step';
import { UnavailableView } from './steps/unavailable.view';

type View =
  | { kind: 'loading' }
  | { kind: 'unavailable'; message: Message }
  | { kind: 'welcome' }
  | { kind: 'verify' }
  | { kind: 'consent' }
  | { kind: 'document' };

const STEP_OF: Partial<Record<View['kind'], CeremonyStep>> = {
  welcome: 'verify',
  verify: 'verify',
  consent: 'consent',
  document: 'review',
};

/**
 * The signer ceremony (FRD-04): one page that moves through Verificar →
 * Aceptar → Revisar y completar → Firmar → Listo. Lightweight by design: no
 * @signatrak/web/data-access, no TanStack Query; HttpClient against the
 * token-scoped REST API only (tech-stack guardrail). Signers are addressed as
 * usted (XR-01); mobile-first at 360 px (XR-08, FR-04-050).
 */
@Component({
  selector: 'st-signing-page',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [TranslatePipe, StepIndicator, WelcomeStep, VerifyStep, ConsentStep, UnavailableView],
  providers: [SigningApi],
  template: `
    <div class="flex min-h-dvh flex-col bg-surface-sunken">
      <header class="border-b border-line bg-surface">
        <div class="mx-auto flex h-14 max-w-3xl items-center justify-between gap-3 px-4">
          <span class="truncate text-label">{{ organizationName() }}</span>
          <!-- Final artwork only (design system: never retype the wordmark). -->
          <img
            src="/logos/signatrak-mark-color.svg"
            alt="SignaTrak"
            height="28"
            class="h-7 w-auto"
          />
        </div>
      </header>

      <main class="mx-auto w-full max-w-3xl flex-1 p-4 sm:p-6">
        @if (step(); as s) {
          <st-step-indicator class="mb-4 block" [step]="s" />
        }
        <section class="rounded-lg border border-line bg-surface p-5 sm:p-8" aria-live="polite">
          @switch (view().kind) {
            @case ('loading') {
              <p class="text-body text-ink-muted" role="status">{{ 'signing.loading' | t }}</p>
            }
            @case ('unavailable') {
              <st-unavailable-view [message]="unavailableMessage()!" />
            }
            @case ('welcome') {
              <st-welcome-step
                [senderName]="ready()!.senderName"
                [organizationName]="ready()!.organizationName"
                [title]="ready()!.envelopeTitle"
                [destination]="ready()!.destination"
                [busy]="busy()"
                [error]="error()"
                (sendCode)="sendCode('verify')"
              />
            }
            @case ('verify') {
              <st-verify-step
                [destination]="codeDestination()"
                [resendInSeconds]="resendIn()"
                [busy]="busy()"
                [resending]="resending()"
                [error]="error()"
                (verify)="verify($event)"
                (resend)="sendCode('resend')"
              />
            }
            @case ('consent') {
              <st-consent-step [busy]="busy()" [error]="error()" (accept)="consent()" />
            }
            @case ('document') {
              <h1 class="text-heading-md outline-none" tabindex="-1" data-step-heading>
                {{ envelope()?.title }}
              </h1>
              <p class="mt-3 text-body" role="status">{{ 'sign.documentReady' | t }}</p>
              @if (envelope()?.message; as m) {
                <p class="mt-4 whitespace-pre-line rounded-md bg-surface-raised p-4 text-body">
                  {{ m }}
                </p>
              }
            }
          }
        </section>
      </main>

      <footer class="p-4 text-center text-caption text-ink-muted">
        {{ 'footer.securedBy' | t }}
      </footer>
    </div>
  `,
})
export class SigningPage {
  /** Route param bound via withComponentInputBinding(). */
  readonly token = input.required<string>();

  private readonly api = inject(SigningApi);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly injector = inject(Injector);

  protected readonly view = signal<View>({ kind: 'loading' });
  protected readonly summary = signal<LinkSummary | null>(null);
  protected readonly envelope = signal<SignerEnvelope | null>(null);
  protected readonly busy = signal(false);
  protected readonly resending = signal(false);
  protected readonly error = signal<Message | null>(null);
  protected readonly codeDestination = signal<string | null>(null);
  protected readonly resendIn = signal(0);

  protected readonly ready = computed(() => {
    const s = this.summary();
    return s?.state === 'ready' ? s : null;
  });
  protected readonly organizationName = computed(
    () => this.envelope()?.organizationName ?? this.ready()?.organizationName ?? '',
  );
  protected readonly step = computed(() => STEP_OF[this.view().kind] ?? null);
  protected readonly unavailableMessage = computed(() => {
    const v = this.view();
    return v.kind === 'unavailable' ? v.message : null;
  });

  constructor() {
    effect(() => {
      this.api.use(this.token());
      void this.start();
    });
  }

  /** FR-04-002, FR-04-003: decide where the signer starts. */
  private async start(): Promise<void> {
    try {
      const summary = await this.api.summary();
      this.summary.set(summary);
      if (summary.state === 'unavailable') {
        this.show({ kind: 'unavailable', message: linkMessage(summary.problem, summary.params) });
      } else if (summary.verified) {
        await this.openEnvelope();
      } else if (summary.lockedForSeconds > 0) {
        this.error.set({ key: 'sign.locked' });
        this.show({ kind: 'verify' });
      } else {
        this.show({ kind: 'welcome' });
      }
    } catch (error) {
      this.fail(error);
      this.show({ kind: 'unavailable', message: { key: 'sign.link.invalid' } });
    }
  }

  /** FR-04-010, BR-04-02. */
  protected async sendCode(from: 'verify' | 'resend'): Promise<void> {
    const flag = from === 'resend' ? this.resending : this.busy;
    flag.set(true);
    this.error.set(null);
    try {
      const sent = await this.api.sendCode();
      this.codeDestination.set(sent.destination);
      this.resendIn.set(sent.resendInSeconds);
      this.show({ kind: 'verify' });
    } catch (error) {
      this.fail(error);
    } finally {
      flag.set(false);
    }
  }

  /** FR-04-011: the session cookie is set by the response. */
  protected async verify(code: string): Promise<void> {
    this.busy.set(true);
    this.error.set(null);
    try {
      await this.api.verify(code);
      await this.openEnvelope();
    } catch (error) {
      this.fail(error);
    } finally {
      this.busy.set(false);
    }
  }

  /** FR-04-020. */
  protected async consent(): Promise<void> {
    this.busy.set(true);
    this.error.set(null);
    try {
      await this.api.consent();
      this.envelope.update((e) => (e ? { ...e, consented: true } : e));
      this.show({ kind: 'document' });
    } catch (error) {
      this.fail(error);
    } finally {
      this.busy.set(false);
    }
  }

  private async openEnvelope(): Promise<void> {
    const envelope = await this.api.envelope();
    this.envelope.set(envelope);
    this.show({ kind: envelope.consented ? 'document' : 'consent' });
  }

  /**
   * BR-04-13: a link that stopped working mid-ceremony shows its page; an
   * ended session goes back to the code (FR-04-011); anything else is shown
   * on the current step.
   */
  private fail(error: unknown): void {
    if (error instanceof SigningApiError && error.linkProblem) {
      this.show({ kind: 'unavailable', message: linkMessage(error.linkProblem, error.params) });
      return;
    }
    if (error instanceof SigningApiError && error.reason === 'sessionRequired') {
      this.error.set({ key: 'sign.sessionExpired' });
      this.show({ kind: 'welcome' });
      return;
    }
    this.error.set(errorMessage(error));
  }

  /** Moves to a view and puts focus on its heading for screen readers (FR-04-051). */
  private show(view: View): void {
    const changed = view.kind !== this.view().kind;
    this.view.set(view);
    if (!changed) return;
    afterNextRender(
      () => this.host.nativeElement.querySelector<HTMLElement>('[data-step-heading]')?.focus(),
      { injector: this.injector },
    );
  }
}
