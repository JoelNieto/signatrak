import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { ButtonDirective, TranslatePipe } from '@signatrak/web/ui';
import type { ReadyCopy } from '../signing-api';
import { CompletedCopyView } from '../copy/completed-copy.view';
import { SealMark } from '../seal-mark';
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
  imports: [ButtonDirective, TranslatePipe, CompletedCopyView, SealMark],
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
    @if (copy(); as c) {
      <!-- FR-07-031: once sealed, the Listo screen is the completed copy. -->
      <p class="mt-6 text-body-lg">{{ 'sign.doneSealed' | t }}</p>
      <st-completed-copy-view
        class="mt-6"
        [copy]="c"
        [sealedUrl]="sealedUrl()"
        [certificateUrl]="certificateUrl()"
      />
    } @else {
      @if (detail(); as key) {
        <p class="mt-6 text-body-lg">{{ key | t: { remitente: senderName() } }}</p>
      }
      @if (state() === 'sealed') {
        <!-- Past the completed copy's 30 days: the session download (FR-06-051). -->
        <div class="mt-6 flex flex-col gap-4 rounded-md border border-seal p-5">
          <p class="flex items-center gap-2 text-label text-seal-text">
            <st-seal-mark class="size-5" />
            {{ 'sign.doneSealed' | t }}
          </p>
          <a stButton size="lg" [href]="downloadUrl()">{{ 'sign.download' | t }}</a>
        </div>
      }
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
  /** FR-07-031: the completed copy, once sealed and while its link is open. */
  readonly copy = input<ReadyCopy | null>(null);
  readonly sealedUrl = input('');
  readonly certificateUrl = input('');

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
