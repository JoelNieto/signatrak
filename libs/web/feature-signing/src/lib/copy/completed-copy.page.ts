import {
  ChangeDetectionStrategy,
  Component,
  computed,
  DestroyRef,
  effect,
  inject,
  input,
  signal,
} from '@angular/core';
import { normalizeHexColour } from '@signatrak/shared/domain';
import { ButtonDirective, TranslatePipe } from '@signatrak/web/ui';
import { CeremonyHeader } from '../ceremony-header';
import { SealMark } from '../seal-mark';
import { SigningApi, SigningApiError, type CompletedCopy } from '../signing-api';
import { errorMessage, linkMessage, type Message } from '../signing-messages';
import { UnavailableView } from '../steps/unavailable.view';
import { CompletedCopyView } from './completed-copy.view';

/** While sealing runs, the page checks again this often, for at most this many tries. */
const SEALING_POLL_MS = 5_000;
const SEALING_POLL_TRIES = 60;

type View =
  | { kind: 'loading' }
  | { kind: 'copy'; copy: CompletedCopy }
  | { kind: 'unavailable'; message: Message };

/**
 * `/firmar/{token}/copia` (FR-07-031): the completed copy, opened from the
 * completed email without a code for 30 days after sealing. Afterwards it
 * sends the signer to the ceremony link, which asks for a code (FR-06-051).
 * Lightweight like the ceremony: HttpClient only.
 */
@Component({
  selector: 'st-completed-copy-page',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    ButtonDirective,
    TranslatePipe,
    CeremonyHeader,
    CompletedCopyView,
    SealMark,
    UnavailableView,
  ],
  providers: [SigningApi],
  template: `
    <div class="flex min-h-dvh flex-col bg-surface">
      <st-ceremony-header
        [organizationName]="ready()?.organizationName ?? ''"
        [logoUrl]="ready()?.branding?.logoUrl ?? null"
        [brandColour]="brandColour()"
      />
      <main class="mx-auto w-full max-w-xl flex-1 px-4 pt-8 pb-10 sm:px-6 sm:pt-12">
        @switch (view().kind) {
          @case ('loading') {
            <p class="text-body text-ink-muted" role="status">{{ 'signing.loading' | t }}</p>
          }
          @case ('unavailable') {
            <st-unavailable-view [message]="unavailable()!" />
          }
          @case ('copy') {
            @if (ready(); as c) {
              <p class="flex items-center gap-2 text-label text-seal-text">
                <st-seal-mark class="size-5" />
                {{ 'copy.sealedOn' | t: { fecha: c.sealedOn } }}
              </p>
              <h1 class="mt-3 text-heading-lg text-balance outline-none" tabindex="-1">
                {{ c.envelopeTitle }}
              </h1>
              <p class="mt-3 text-body-lg text-ink-muted">
                {{ 'copy.from' | t: { remitente: c.senderName, organizacion: c.organizationName } }}
              </p>
              <st-completed-copy-view
                class="mt-8"
                [copy]="c"
                [sealedUrl]="api.copyPartUrl('documents')"
                [certificateUrl]="api.copyPartUrl('certificate')"
              />
            } @else if (closedUntil(); as fecha) {
              <h1 class="text-heading-lg outline-none" tabindex="-1">
                {{ 'copy.closedTitle' | t }}
              </h1>
              <p class="mt-4 text-body-lg">{{ 'copy.closed' | t: { fecha } }}</p>
              <a stButton size="lg" class="mt-8 w-full sm:w-auto" [href]="'/firmar/' + token()">
                {{ 'copy.closedAction' | t }}
              </a>
            } @else {
              <h1 class="text-heading-lg outline-none" tabindex="-1">{{ 'sign.done' | t }}</h1>
              <p class="mt-4 text-body-lg" role="status">{{ 'copy.sealing' | t }}</p>
            }
          }
        }
      </main>
      <footer class="p-4 text-center text-caption text-ink-muted">
        {{ 'footer.securedBy' | t }}
      </footer>
    </div>
  `,
})
export class CompletedCopyPage {
  /** Route param bound via withComponentInputBinding(). */
  readonly token = input.required<string>();

  protected readonly api = inject(SigningApi);
  protected readonly view = signal<View>({ kind: 'loading' });
  private timer: ReturnType<typeof setTimeout> | null = null;

  protected readonly ready = computed(() => {
    const v = this.view();
    return v.kind === 'copy' && v.copy.state === 'ready' ? v.copy : null;
  });
  protected readonly closedUntil = computed(() => {
    const v = this.view();
    return v.kind === 'copy' && v.copy.state === 'closed' ? v.copy.openUntil : null;
  });
  protected readonly unavailable = computed(() => {
    const v = this.view();
    return v.kind === 'unavailable' ? v.message : null;
  });
  protected readonly brandColour = computed(() => {
    const colour = this.ready()?.branding.colour;
    return colour ? normalizeHexColour(colour) : null;
  });

  constructor() {
    inject(DestroyRef).onDestroy(() => this.stop());
    effect(() => {
      this.api.use(this.token());
      this.stop();
      void this.load(0);
    });
  }

  private async load(tries: number): Promise<void> {
    try {
      const copy = await this.api.completedCopy();
      this.view.set({ kind: 'copy', copy });
      // FR-06-043: the copy appears as soon as sealing finishes.
      if (copy.state === 'sealing' && tries < SEALING_POLL_TRIES) {
        this.timer = setTimeout(() => void this.load(tries + 1), SEALING_POLL_MS);
      }
    } catch (error) {
      const message =
        error instanceof SigningApiError && error.linkProblem
          ? linkMessage(error.linkProblem, error.params)
          : errorMessage(error);
      this.view.set({ kind: 'unavailable', message });
    }
  }

  private stop(): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
  }
}
