import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { ButtonDirective, TranslatePipe } from '@signatrak/web/ui';
import type { ReadyCopy } from '../signing-api';
import { SealMark } from '../seal-mark';

/**
 * The completed copy (FR-07-031): the two downloads (FR-06-050 parts), the
 * verification code for /verificar (FR-06-055), who signed and when, and the
 * documents. The verification block is the one Seal Gold element (XR-13):
 * it is what certifies this copy.
 */
@Component({
  selector: 'st-completed-copy-view',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ButtonDirective, TranslatePipe, SealMark],
  host: { class: 'block' },
  template: `
    @let c = copy();
    <div class="flex flex-col gap-3 sm:flex-row">
      <a stButton size="lg" [href]="sealedUrl()" data-download="documents">
        {{ 'sign.download' | t }}
      </a>
      <a
        stButton
        variant="secondary"
        size="lg"
        [href]="certificateUrl()"
        data-download="certificate"
      >
        {{ 'copy.downloadCertificate' | t }}
      </a>
    </div>
    <p class="mt-3 text-body-sm text-ink-muted">{{ 'copy.downloadSealedHint' | t }}</p>

    <!-- FR-06-055: anyone can check this copy; the code is what ties it to the seal. -->
    <section
      class="mt-10 rounded-md border border-seal p-5"
      aria-labelledby="copy-verify-title"
      data-verify
    >
      <h2 id="copy-verify-title" class="flex items-center gap-2 text-label text-seal-text">
        <st-seal-mark class="size-5" />
        {{ 'copy.verifyTitle' | t }}
      </h2>
      <p class="mt-3 font-mono text-heading-md tracking-wider select-all">
        {{ c.verificationCode }}
      </p>
      <p class="mt-2 text-body-sm text-ink-muted">{{ 'copy.verifyText' | t }}</p>
      <a
        class="mt-2 inline-flex min-h-11 items-center rounded-sm text-body-sm text-brand underline focus-ring"
        target="_blank"
        rel="noopener"
        [href]="'/verificar/' + c.verificationCode"
        >{{ 'copy.verifyLink' | t }}</a
      >
    </section>

    <section class="mt-10" aria-labelledby="copy-signers-title">
      <h2 id="copy-signers-title" class="text-heading-md">{{ 'copy.signers' | t }}</h2>
      <ol class="mt-3 border-t border-line">
        @for (s of c.signers; track $index) {
          <li
            class="flex flex-wrap items-baseline justify-between gap-x-4 border-b border-line py-3"
          >
            <span class="text-body font-medium">{{ s.name }}</span>
            @if (s.signedOn; as fecha) {
              <span class="flex items-center gap-1.5 text-body-sm text-ink-muted">
                <svg viewBox="0 0 16 16" class="size-4 fill-success" aria-hidden="true">
                  <path d="M6.4 11.6 2.8 8l1.1-1.1 2.5 2.5 5.7-5.7 1.1 1.1z" />
                </svg>
                {{ 'copy.signedOn' | t: { fecha } }}
              </span>
            }
          </li>
        }
      </ol>
    </section>

    <section class="mt-10" aria-labelledby="copy-documents-title">
      <h2 id="copy-documents-title" class="text-heading-md">{{ 'copy.documents' | t }}</h2>
      <ul class="mt-3 border-t border-line">
        @for (d of c.documents; track $index) {
          <li
            class="flex flex-wrap items-baseline justify-between gap-x-4 border-b border-line py-3"
          >
            <span class="min-w-0 text-body break-words">{{ d.name }}</span>
            @if (d.pageCount; as n) {
              <span class="text-body-sm text-ink-muted">{{
                n === 1 ? ('copy.pages.one' | t) : ('copy.pages.other' | t: { n })
              }}</span>
            }
          </li>
        }
      </ul>
    </section>

    <p class="mt-8 text-body-sm text-ink-muted">
      {{ 'copy.openUntil' | t: { fecha: c.openUntil } }}
    </p>
  `,
})
export class CompletedCopyView {
  readonly copy = input.required<ReadyCopy>();
  /** Same-origin URLs of the two parts (FR-07-031); the server redirects to a short-lived URL. */
  readonly sealedUrl = input.required<string>();
  readonly certificateUrl = input.required<string>();
}
