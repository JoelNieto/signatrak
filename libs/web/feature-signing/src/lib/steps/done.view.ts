import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { ButtonDirective, TranslatePipe } from '@signatrak/web/ui';
import type { MessageKey } from '@signatrak/shared/i18n';

export type DoneState = 'waiting' | 'sealing' | 'sealed' | 'declined';

/**
 * Listo (FR-04-044) and the declined confirmation (FR-04-043). The signer's
 * own signature is shown on a signature line as the confirmation. Seal gold is
 * used only when the envelope is sealed (XR-13); the download needs a live
 * session, which the signer has here.
 */
@Component({
  selector: 'st-done-view',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ButtonDirective, TranslatePipe],
  template: `
    <h1 class="text-heading-lg outline-none" tabindex="-1" data-step-heading>
      {{ (state() === 'declined' ? 'sign.declineTitle' : 'sign.done') | t }}
    </h1>
    @if (state() !== 'declined' && signatureUrl(); as src) {
      <!-- What the signer just did, shown the way it looks on paper: the signature on its line. -->
      <figure class="mt-8" data-signature-line>
        <img [src]="src" alt="" class="h-20 w-auto max-w-full object-contain object-left" />
        <figcaption class="border-t border-ink pt-2">
          <span class="block text-body font-medium">{{ signerName() }}</span>
          <span class="block text-body-sm text-ink-muted">{{
            'sign.doneSignedOn' | t: { fecha: signedOn() }
          }}</span>
        </figcaption>
      </figure>
    }
    @if (detail(); as key) {
      <p class="mt-6 text-body-lg">{{ key | t: { remitente: senderName() } }}</p>
    }
    @if (state() === 'sealed') {
      <div class="mt-6 flex flex-col gap-4 rounded-md border border-seal p-5">
        <p class="flex items-center gap-2 text-label text-seal-text">
          <svg aria-hidden="true" viewBox="0 0 20 20" class="size-5 fill-current">
            <path
              d="M10 1.5l2.2 1.6 2.7-.1.8 2.6 2.2 1.6-.9 2.6.9 2.6-2.2 1.6-.8 2.6-2.7-.1L10 18.5l-2.2-1.6-2.7.1-.8-2.6-2.2-1.6.9-2.6-.9-2.6 2.2-1.6.8-2.6 2.7.1L10 1.5zm-1.2 11.3l5-5-1.1-1.1-3.9 3.9-1.8-1.8-1.1 1.1 2.9 2.9z"
            />
          </svg>
          {{ 'sign.doneSealed' | t }}
        </p>
        <a stButton size="lg" [href]="downloadUrl()">{{ 'sign.download' | t }}</a>
      </div>
    }
  `,
})
export class DoneView {
  readonly state = input.required<DoneState>();
  readonly senderName = input('');
  readonly downloadUrl = input('');
  /** The adopted signature, the signer's name and the signing date (BR-04-12), when there is one. */
  readonly signatureUrl = input<string | null>(null);
  readonly signerName = input('');
  readonly signedOn = input('');

  protected readonly detail = computed<MessageKey | null>(() => {
    switch (this.state()) {
      case 'declined':
        return 'sign.declined';
      case 'sealing':
        return 'sign.doneSealing';
      case 'sealed':
        return null;
      default:
        return 'sign.doneWaiting';
    }
  });
}
