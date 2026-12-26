import {
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  signal,
  viewChild,
  type OnInit,
} from '@angular/core';
import { AccountProfile, MemberSession, type SavedSignatures } from '@signatrak/web/data-access';
import { defaultInitials, type SignatureKind } from '@signatrak/shared/domain';
import { translate, type MessageKey } from '@signatrak/shared/i18n';
import {
  ButtonDirective,
  DialogComponent,
  SignaturePad,
  TranslatePipe,
  type SignaturePadTexts,
} from '@signatrak/web/ui';
import { problemOf, type Problem } from './profile-errors';

const PAD_TEXTS: SignaturePadTexts = {
  typeName: 'profile.signature.typeName',
  typeInitials: 'profile.signature.typeInitials',
  drawHint: 'profile.signature.drawHint',
  drawEmpty: 'profile.signature.drawEmpty',
  typeEmpty: 'profile.signature.typeEmpty',
  uploadEmpty: 'profile.signature.uploadEmpty',
  wrongType: 'profile.signature.wrongType',
};

/**
 * FR-01-051: one signature and one set of initials, made in the same pad as the
 * ceremony and offered there when the member signs from the app (FR-04-033).
 */
@Component({
  selector: 'st-signature-section',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ButtonDirective, DialogComponent, SignaturePad, TranslatePipe],
  template: `
    <section
      class="rounded-lg border border-line bg-surface p-5 sm:p-6"
      aria-labelledby="st-psig-title"
    >
      <h2 id="st-psig-title" class="text-heading-md">{{ 'profile.signature.title' | t }}</h2>
      <p class="mt-1 text-body-sm text-ink-muted">{{ 'profile.signature.lead' | t }}</p>
      @if (saved(); as s) {
        <ul class="mt-4 grid gap-4 sm:grid-cols-2">
          @for (kind of kinds; track kind) {
            <li class="flex flex-col gap-2" [attr.data-signature]="kind">
              <span class="text-label">{{ labels[kind] | t }}</span>
              <div
                class="flex h-28 items-center justify-center rounded-md border border-line bg-surface p-2"
              >
                @if (s[kind]; as image) {
                  <img
                    [src]="image.imageUrl"
                    [alt]="labels[kind] | t"
                    class="size-full object-contain"
                  />
                } @else {
                  <span class="text-body-sm text-ink-muted">
                    {{ 'profile.signature.none' | t }}
                  </span>
                }
              </div>
              <div class="flex gap-2">
                <button
                  stButton
                  variant="secondary"
                  size="sm"
                  type="button"
                  [attr.aria-label]="
                    actionLabel(
                      s[kind] ? 'profile.signature.change' : 'profile.signature.add',
                      kind
                    )
                  "
                  (click)="edit(kind)"
                >
                  {{ (s[kind] ? 'profile.signature.change' : 'profile.signature.add') | t }}
                </button>
                @if (s[kind]) {
                  <button
                    stButton
                    variant="quiet"
                    size="sm"
                    type="button"
                    [attr.aria-label]="actionLabel('profile.signature.delete', kind)"
                    [loading]="deleting() === kind"
                    (click)="remove(kind)"
                  >
                    {{ 'profile.signature.delete' | t }}
                  </button>
                }
              </div>
            </li>
          }
        </ul>
      }
      <p class="mt-2 min-h-5 text-body-sm" role="status" [class.text-danger]="problem()">
        @if (problem(); as p) {
          {{ p.key | t: p.params }}
        } @else if (done(); as key) {
          {{ key | t }}
        }
      </p>
    </section>

    <st-dialog
      [open]="editing() !== null"
      [heading]="
        (editing() === 'initials'
          ? 'profile.signature.dialogInitials'
          : 'profile.signature.dialogSignature'
        ) | t
      "
      (closed)="editing.set(null)"
    >
      @if (editing(); as kind) {
        <st-signature-pad [kind]="kind" [defaultText]="defaultText()" [texts]="padTexts" />
        @if (dialogProblem(); as p) {
          <p class="text-body-sm text-danger" role="alert">{{ p.key | t: p.params }}</p>
        }
        <div class="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <button stButton variant="secondary" type="button" (click)="editing.set(null)">
            {{ 'profile.cancel' | t }}
          </button>
          <button stButton type="button" [loading]="busy()" (click)="save(kind)">
            {{ 'profile.save' | t }}
          </button>
        </div>
      }
    </st-dialog>
  `,
})
export class SignatureSection implements OnInit {
  private readonly profile = inject(AccountProfile);
  private readonly member = inject(MemberSession).member;
  private readonly pad = viewChild(SignaturePad);

  protected readonly padTexts = PAD_TEXTS;
  protected readonly kinds: SignatureKind[] = ['signature', 'initials'];
  protected readonly labels: Record<SignatureKind, MessageKey> = {
    signature: 'profile.signature.signature',
    initials: 'profile.signature.initials',
  };
  protected readonly saved = signal<SavedSignatures | null>(null);
  protected readonly editing = signal<SignatureKind | null>(null);
  protected readonly busy = signal(false);
  protected readonly deleting = signal<SignatureKind | null>(null);
  protected readonly done = signal<MessageKey | null>(null);
  protected readonly problem = signal<Problem | null>(null);
  protected readonly dialogProblem = signal<Problem | null>(null);
  protected readonly defaultText = computed(() => {
    const name = this.member()?.name ?? '';
    return this.editing() === 'initials' ? defaultInitials(name) : name;
  });

  async ngOnInit(): Promise<void> {
    try {
      this.saved.set(await this.profile.savedSignatures());
    } catch {
      this.problem.set({ key: 'profile.loadError', params: {} });
    }
  }

  /** "Cambiar: Firma": the two rows' buttons read differently to a screen reader. */
  protected actionLabel(action: MessageKey, kind: SignatureKind): string {
    return translate('profile.signature.action', {
      accion: translate(action),
      tipo: translate(this.labels[kind]),
    });
  }

  protected edit(kind: SignatureKind): void {
    this.done.set(null);
    this.problem.set(null);
    this.dialogProblem.set(null);
    this.editing.set(kind);
  }

  protected async save(kind: SignatureKind): Promise<void> {
    if (this.busy()) return;
    this.busy.set(true);
    this.dialogProblem.set(null);
    try {
      const draft = await this.pad()?.capture();
      if (!draft) return;
      this.saved.set(await this.profile.saveSignature({ kind, ...draft }));
      this.editing.set(null);
      this.done.set('profile.saved');
    } catch (error) {
      this.dialogProblem.set(problemOf(error));
    } finally {
      this.busy.set(false);
    }
  }

  protected async remove(kind: SignatureKind): Promise<void> {
    this.deleting.set(kind);
    this.done.set(null);
    this.problem.set(null);
    try {
      this.saved.set(await this.profile.deleteSignature(kind));
      this.done.set('profile.signature.deleted');
    } catch (error) {
      this.problem.set(problemOf(error));
    } finally {
      this.deleting.set(null);
    }
  }
}
