import {
  afterNextRender,
  DestroyRef,
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  computed,
  effect,
  inject,
  Injector,
  input,
  linkedSignal,
  signal,
} from '@angular/core';
import { normalizeHexColour } from '@signatrak/shared/domain';
import { ButtonDirective, TranslatePipe } from '@signatrak/web/ui';
import {
  SigningApi,
  SigningApiError,
  type FinishResult,
  type ReadyCopy,
  type LinkSummary,
  type SignerEnvelope,
} from './signing-api';
import { errorMessage, linkMessage, type Message } from './signing-messages';
import { CEREMONY_STEPS, StepIndicator, type CeremonyStep } from './steps/step-indicator';
import { WelcomeStep } from './steps/welcome.step';
import { VerifyStep } from './steps/verify.step';
import { ConsentStep } from './steps/consent.step';
import { UnavailableView } from './steps/unavailable.view';
import { DoneView, type DoneState } from './steps/done.view';
import { DocumentStep } from './document/document.step';
import { CeremonyHeader } from './ceremony-header';

type View =
  | { kind: 'loading' }
  | { kind: 'unavailable'; message: Message }
  | { kind: 'welcome' }
  | { kind: 'verify' }
  | { kind: 'consent' }
  | { kind: 'document' }
  | { kind: 'done'; state: DoneState };

const STEP_OF: Partial<Record<View['kind'], CeremonyStep>> = {
  welcome: 'verify',
  verify: 'verify',
  consent: 'consent',
  document: 'review',
  done: 'done',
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
  imports: [
    ButtonDirective,
    TranslatePipe,
    StepIndicator,
    WelcomeStep,
    VerifyStep,
    ConsentStep,
    UnavailableView,
    DocumentStep,
    DoneView,
    CeremonyHeader,
  ],
  providers: [SigningApi],
  template: `
    <div class="flex min-h-dvh flex-col bg-surface">
      <st-ceremony-header
        [organizationName]="organizationName()"
        [logoUrl]="logoUrl()"
        [brandColour]="brandColour()"
        [column]="column()"
        [progress]="step() ? progress() : null"
      />

      <main class="mx-auto w-full flex-1 px-4 pt-8 pb-10 sm:px-6 sm:pt-12" [class]="column()">
        @if (step(); as s) {
          <st-step-indicator class="mb-3 block" [step]="s" />
        }
        <section>
          <!-- Each ceremony step slides in (navigation audit, motion). -->
          @for (kind of [view().kind]; track kind) {
            <div [attr.data-step-panel]="animateStep() ? '' : null">
              @switch (view().kind) {
                @case ('loading') {
                  <p class="text-body text-ink-muted" role="status">{{ 'signing.loading' | t }}</p>
                }
                @case ('unavailable') {
                  <st-unavailable-view [message]="unavailableMessage()!">
                    @if (sealedCopyOffered()) {
                      <!-- FR-04-003 "Descargar": already signed and sealed; a fresh code first (FRD-04 "Decisions"). -->
                      <p class="mt-3 text-body">{{ 'sign.downloadVerify' | t }}</p>
                      @if (error(); as e) {
                        <p class="mt-3 text-body-sm text-danger" role="alert">
                          {{ e.key | t: e.params }}
                        </p>
                      }
                      <button
                        stButton
                        size="lg"
                        type="button"
                        class="mt-5 w-full sm:w-auto"
                        [loading]="busy()"
                        (click)="startSealedCopy()"
                      >
                        {{ 'sign.sendCode' | t }}
                      </button>
                    }
                  </st-unavailable-view>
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
                  <st-document-step
                    [envelope]="envelope()!"
                    (envelopeChange)="envelope.set($event)"
                    (finished)="onFinished($event)"
                    (declined)="show({ kind: 'done', state: 'declined' })"
                    (failed)="fail($event)"
                  />
                }
                @case ('done') {
                  <st-done-view
                    [state]="doneState()!"
                    [senderName]="envelope()?.senderName ?? ''"
                    [downloadUrl]="downloadUrl()"
                    [signatureUrl]="envelope()?.signatures?.signature?.imageUrl ?? null"
                    [signerName]="envelope()?.preview?.name ?? ''"
                    [signedOn]="envelope()?.preview?.dateSigned ?? ''"
                    [copy]="copy()"
                    [sealedUrl]="copyPartUrl('documents')"
                    [certificateUrl]="copyPartUrl('certificate')"
                  />
                }
              }
            </div>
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
  /** Steps slide in, but not the first view after loading (never on page load). */
  protected readonly animateStep = linkedSignal<View['kind'], boolean>({
    source: () => this.view().kind,
    computation: (kind, previous) => !!previous && previous.source !== 'loading',
  });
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
  /** FR-02-031: the accent only when it is a colour the server accepted (3:1 on white). */
  protected readonly brandColour = computed(() => {
    const colour = this.ready()?.branding?.colour;
    return colour ? normalizeHexColour(colour) : null;
  });
  protected readonly logoUrl = computed(() => this.ready()?.branding?.logoUrl ?? null);
  protected readonly step = computed<CeremonyStep | null>(() => {
    const kind = this.view().kind;
    if (kind === 'document' && this.envelope()?.progress.canFinish) return 'sign';
    return STEP_OF[kind] ?? null;
  });
  /** One column width for the header and the step, so their left edges line up. */
  protected readonly column = computed(() =>
    this.view().kind === 'document' ? 'max-w-3xl' : 'max-w-xl',
  );
  /** How far along the header's progress line is (0..1): a fifth per step. */
  protected readonly progress = computed(() => {
    const s = this.step();
    return s ? (CEREMONY_STEPS.indexOf(s) + 1) / CEREMONY_STEPS.length : 0;
  });
  protected readonly doneState = computed(() => {
    const v = this.view();
    return v.kind === 'done' ? v.state : null;
  });
  /** Signed and sealed: the link may still fetch the sealed copy after a new code. */
  protected readonly sealedCopyOffered = computed(() => {
    const s = this.summary();
    return (
      this.view().kind === 'unavailable' &&
      s?.state === 'unavailable' &&
      s.problem === 'signed' &&
      s.params['sealed'] === true
    );
  });
  private readonly sealedCopy = signal(false);
  /** FR-07-031: the completed copy, shown on Listo once sealing is done. */
  protected readonly copy = signal<ReadyCopy | null>(null);
  private copyTimer: ReturnType<typeof setTimeout> | null = null;
  protected readonly downloadUrl = computed(() => {
    this.token();
    return this.api.downloadUrl();
  });
  protected readonly unavailableMessage = computed(() => {
    const v = this.view();
    return v.kind === 'unavailable' ? v.message : null;
  });

  constructor() {
    inject(DestroyRef).onDestroy(() => this.stopCopy());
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
      if (this.sealedCopy()) {
        this.show({ kind: 'done', state: 'sealed' });
        void this.loadCopy(0);
      } else await this.openEnvelope();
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
  protected fail(error: unknown): void {
    if (error instanceof SigningApiError && error.linkProblem) {
      this.show({ kind: 'unavailable', message: linkMessage(error.linkProblem, error.params) });
      return;
    }
    if (error instanceof SigningApiError && error.reason === 'sessionRequired') {
      this.error.set({ key: 'sign.sessionExpired' });
      const s = this.summary();
      if (s?.state === 'unavailable') {
        this.show({ kind: 'unavailable', message: linkMessage(s.problem, s.params) });
      } else {
        this.show({ kind: 'welcome' });
      }
      return;
    }
    this.error.set(errorMessage(error));
  }

  /** FR-04-044: what the completion screen can offer right now. */
  protected onFinished(result: FinishResult): void {
    const state: DoneState = !result.envelopeCompleted
      ? 'waiting'
      : result.sealed
        ? 'sealed'
        : 'sealing';
    this.show({ kind: 'done', state });
    if (result.envelopeCompleted) void this.loadCopy(0);
  }

  protected copyPartUrl(part: 'documents' | 'certificate'): string {
    this.token();
    return this.api.copyPartUrl(part);
  }

  /**
   * FR-07-031: Listo becomes the completed copy. Sealing runs after the last
   * finish (FRD-06), so check again every few seconds for a while.
   */
  private async loadCopy(tries: number): Promise<void> {
    try {
      const copy = await this.api.completedCopy();
      if (copy.state === 'ready') {
        this.copy.set(copy);
        this.show({ kind: 'done', state: 'sealed' });
      } else if (copy.state === 'sealing' && tries < 60) {
        this.copyTimer = setTimeout(() => void this.loadCopy(tries + 1), 5_000);
      }
    } catch {
      // The Listo screen already says a copy will arrive by email.
    }
  }

  private stopCopy(): void {
    if (this.copyTimer) clearTimeout(this.copyTimer);
    this.copyTimer = null;
  }

  /** The sealed copy of an envelope the signer already signed (FRD-04 "Decisions"). */
  protected startSealedCopy(): Promise<void> {
    this.sealedCopy.set(true);
    return this.sendCode('verify');
  }

  /** Moves to a view and puts focus on its heading for screen readers (FR-04-051). */
  protected show(view: View): void {
    const changed = view.kind !== this.view().kind;
    this.view.set(view);
    if (!changed) return;
    afterNextRender(
      () => this.host.nativeElement.querySelector<HTMLElement>('[data-step-heading]')?.focus(),
      { injector: this.injector },
    );
  }
}
