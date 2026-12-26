import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  inject,
  input,
  output,
  signal,
  viewChild,
} from '@angular/core';
import { defaultInitials } from '@signatrak/shared/domain';
import {
  ButtonDirective,
  DialogComponent,
  SignaturePad,
  TranslatePipe,
  type SignaturePadTexts,
} from '@signatrak/web/ui';
import {
  SigningApi,
  SigningApiError,
  type AdoptedSignature,
  type SavedSignature,
  type SignatureKind,
} from '../signing-api';
import { errorMessage, type Message } from '../signing-messages';

const PAD_TEXTS: SignaturePadTexts = {
  typeName: 'sign.adopt.typeName',
  typeInitials: 'sign.adopt.typeInitials',
  drawHint: 'sign.adopt.drawHint',
  drawEmpty: 'sign.adopt.drawEmpty',
  typeEmpty: 'sign.adopt.typeEmpty',
  uploadEmpty: 'sign.adopt.uploadEmpty',
  wrongType: 'sign.adopt.wrongType',
};

/**
 * Adoptar firma (FR-04-030, FR-04-031): make a signature in the pad, or, for a
 * signer who has one saved, use it (FR-04-033): from the member's profile, or
 * remembered for the email they verified. They can always make another one.
 * The adopted image is then used for the field that opened the dialog.
 */
@Component({
  selector: 'st-adopt-signature-dialog',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ButtonDirective, DialogComponent, SignaturePad, TranslatePipe],
  template: `
    <st-dialog
      [open]="open()"
      [heading]="(kind() === 'initials' ? 'sign.adopt.initials' : 'sign.adopt.signature') | t"
      (closed)="closed.emit()"
    >
      @if (open()) {
        <p class="text-body-sm text-ink-muted">{{ 'sign.adopt.intro' | t }}</p>
        @if (offered(); as image) {
          <!-- FR-04-033 -->
          <figure class="flex flex-col gap-2" data-saved-signature>
            <figcaption class="text-label">
              {{ (kind() === 'initials' ? 'sign.saved.initials' : 'sign.saved.signature') | t }}
            </figcaption>
            <img
              [src]="image.imageUrl"
              alt=""
              class="h-28 w-full rounded-md border border-line bg-surface object-contain p-2"
            />
          </figure>
          <div class="flex flex-wrap gap-2">
            <button stButton variant="quiet" type="button" (click)="makeAnother()">
              {{ 'sign.saved.another' | t }}
            </button>
            @if (canRemember()) {
              <button
                stButton
                variant="quiet"
                type="button"
                [loading]="forgetting()"
                (click)="forget()"
              >
                {{ 'sign.saved.forget' | t }}
              </button>
            }
          </div>
        } @else {
          <st-signature-pad [kind]="kind()" [defaultText]="typedDefault()" [texts]="padTexts" />
          @if (canRemember()) {
            <label class="flex min-h-11 items-start gap-3">
              <input
                type="checkbox"
                class="mt-0.5 size-5 accent-brand focus-ring"
                data-remember
                [checked]="remember()"
                (change)="remember.set($any($event.target).checked)"
              />
              <span class="flex flex-col">
                <span class="text-body">{{ 'sign.saved.remember' | t }}</span>
                <span class="text-caption text-ink-muted">{{ 'sign.saved.rememberHint' | t }}</span>
              </span>
            </label>
          }
        }

        @if (error(); as e) {
          <p class="text-body-sm text-danger" role="alert">{{ e.key | t: e.params }}</p>
        }
        <div class="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <button stButton variant="secondary" size="lg" type="button" (click)="closed.emit()">
            {{ 'sign.back' | t }}
          </button>
          <button stButton size="lg" type="button" [loading]="busy()" (click)="adopt()">
            {{ (offered() ? 'sign.saved.submit' : 'sign.adopt.submit') | t }}
          </button>
        </div>
      }
    </st-dialog>
  `,
})
export class AdoptSignatureDialog {
  readonly open = input(false);
  readonly kind = input.required<SignatureKind>();
  readonly signerName = input.required<string>();
  readonly initials = input.required<string>();
  /** FR-04-033: the image saved for this signer, when there is one. */
  readonly saved = input<SavedSignature | null>(null);
  /** The signer verified by email: offer to remember what they make, or to forget it. */
  readonly canRemember = input(false);
  /** The saved image of this kind no longer exists. */
  readonly forgotten = output<SignatureKind>();
  readonly adopted = output<AdoptedSignature>();
  /** A refusal the page must handle (link stopped working, session ended). */
  readonly failed = output<SigningApiError>();
  readonly closed = output<void>();

  private readonly api = inject(SigningApi);
  private readonly pad = viewChild(SignaturePad);

  protected readonly padTexts = PAD_TEXTS;
  protected readonly busy = signal(false);
  protected readonly error = signal<Message | null>(null);
  protected readonly remember = signal(true);
  protected readonly forgetting = signal(false);
  private readonly another = signal(false);
  protected readonly offered = computed(() => (this.another() ? null : this.saved()));

  protected readonly typedDefault = computed(() =>
    // FR-04-031: typed initials default to the first letters of the name.
    this.kind() === 'initials'
      ? this.initials() || defaultInitials(this.signerName())
      : this.signerName(),
  );

  constructor() {
    effect(() => {
      if (!this.open()) return;
      this.another.set(false);
      this.remember.set(true);
      this.error.set(null);
    });
  }

  protected makeAnother(): void {
    this.error.set(null);
    this.another.set(true);
  }

  protected async forget(): Promise<void> {
    this.error.set(null);
    this.forgetting.set(true);
    try {
      await this.api.forgetSaved(this.kind());
      this.makeAnother();
      this.forgotten.emit(this.kind());
    } catch (error) {
      this.refused(error);
    } finally {
      this.forgetting.set(false);
    }
  }

  protected async adopt(): Promise<void> {
    this.error.set(null);
    this.busy.set(true);
    try {
      if (this.offered()) {
        this.adopted.emit(await this.api.adoptSaved(this.kind()));
        return;
      }
      const draft = await this.pad()?.capture();
      if (!draft) return;
      const body = this.canRemember() ? { ...draft, remember: this.remember() } : draft;
      this.adopted.emit(await this.api.adoptSignature(this.kind(), body));
    } catch (error) {
      if (
        this.offered() &&
        error instanceof SigningApiError &&
        error.status === 404 &&
        !error.linkProblem
      ) {
        // Deleted meanwhile: the pad still works.
        this.makeAnother();
        this.error.set({ key: 'sign.saved.gone' });
      } else {
        this.refused(error);
      }
    } finally {
      this.busy.set(false);
    }
  }

  private refused(error: unknown): void {
    if (
      error instanceof SigningApiError &&
      (error.linkProblem || error.reason === 'sessionRequired')
    ) {
      this.failed.emit(error);
    } else {
      this.error.set(errorMessage(error));
    }
  }
}
