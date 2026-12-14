import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  inject,
  input,
  signal,
  untracked,
} from '@angular/core';
import { NgTemplateOutlet } from '@angular/common';
import { Router } from '@angular/router';
import { ButtonDirective, InputDirective, TranslatePipe } from '@signatrak/web/ui';
import { formatDateTime, type MessageKey } from '@signatrak/shared/i18n';
import { formatVerificationCode, normalizeSealVerificationCode } from '@signatrak/shared/domain';
import { sha256Hex, VerifyApi, type LookupOutcome } from './verify-api';

type View =
  | { kind: 'form'; problem: MessageKey | null }
  | { kind: 'checking' }
  | (LookupOutcome & { by?: 'code' | 'file' });

/**
 * Verificar (FR-06-052..055): a third party checks a verification code or the
 * signed PDF. The PDF is hashed here and never uploaded. Visitors are
 * addressed as usted (XR-01); Seal Gold marks only a verified result (XR-13).
 */
@Component({
  selector: 'st-verify-page',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ButtonDirective, InputDirective, NgTemplateOutlet, TranslatePipe],
  providers: [VerifyApi],
  template: `
    <div class="flex min-h-dvh flex-col bg-surface-sunken">
      <header class="border-b border-line bg-surface">
        <div class="mx-auto flex h-14 max-w-3xl items-center px-4">
          <!-- Final artwork only (design system: never retype the wordmark). -->
          <img
            src="/logos/signatrak-horizontal-color.svg"
            alt="SignaTrak"
            height="28"
            class="h-7 w-auto"
          />
        </div>
      </header>

      <main class="mx-auto w-full max-w-3xl flex-1 p-4 sm:p-6">
        <section class="rounded-lg border border-line bg-surface p-5 sm:p-8" aria-live="polite">
          @switch (view().kind) {
            @case ('checking') {
              <p class="text-body text-ink-muted" role="status">{{ 'verify.checking' | t }}</p>
            }
            @case ('match') {
              @if (match(); as m) {
                <div class="rounded-md border-2 border-seal p-4" data-match>
                  <h1 class="text-heading-md text-seal-text">{{ 'verify.match' | t }}</h1>
                  <p class="mt-2 text-body">
                    {{
                      (byFile() ? 'verify.matchDetail' : 'verify.matchDetailCode')
                        | t: { fecha: format(m.completedAt) }
                    }}
                  </p>
                </div>
                <dl class="mt-5 grid gap-x-6 gap-y-3 sm:grid-cols-[auto_1fr]">
                  <dt class="text-label text-ink-muted">{{ 'verify.field.title' | t }}</dt>
                  <dd>{{ m.envelopeTitle }}</dd>
                  <dt class="text-label text-ink-muted">{{ 'verify.field.organization' | t }}</dt>
                  <dd>{{ m.organizationName }}</dd>
                  <dt class="text-label text-ink-muted">{{ 'verify.field.completed' | t }}</dt>
                  <dd>{{ format(m.completedAt) }}</dd>
                  <dt class="text-label text-ink-muted">{{ 'verify.field.documents' | t }}</dt>
                  <dd>
                    <ul>
                      @for (d of m.documentNames; track $index) {
                        <li>{{ d }}</li>
                      }
                    </ul>
                  </dd>
                  <dt class="text-label text-ink-muted">{{ 'verify.field.signers' | t }}</dt>
                  <dd>
                    <ul>
                      @for (s of m.signers; track $index) {
                        <li>
                          {{ s.name }} <span class="text-ink-muted">· {{ s.email }}</span>
                        </li>
                      }
                    </ul>
                  </dd>
                  <dt class="text-label text-ink-muted">{{ 'verify.field.code' | t }}</dt>
                  <dd class="font-mono">{{ m.verificationCode }}</dd>
                  <dt class="text-label text-ink-muted">{{ 'verify.field.hash' | t }}</dt>
                  <dd class="font-mono text-caption break-all">{{ m.finalHash }}</dd>
                </dl>
                @if (m.chainIntact) {
                  <p class="mt-5 text-body-sm text-ink-muted">{{ 'verify.chainOk' | t }}</p>
                } @else {
                  <p class="mt-5 text-body-sm text-danger" role="alert">
                    {{ 'verify.chainBroken' | t }}
                  </p>
                }
              }
              <ng-container *ngTemplateOutlet="again" />
            }
            @case ('noMatch') {
              <h1 class="text-heading-md">{{ 'verify.noMatch' | t }}</h1>
              <p class="mt-3 text-body">{{ 'verify.noMatchHint' | t }}</p>
              <ng-container *ngTemplateOutlet="again" />
            }
            @case ('rateLimited') {
              <h1 class="text-heading-md">{{ 'verify.title' | t }}</h1>
              <p class="mt-3 text-body text-danger" role="alert">{{ 'verify.rateLimited' | t }}</p>
              <ng-container *ngTemplateOutlet="again" />
            }
            @case ('error') {
              <h1 class="text-heading-md">{{ 'verify.title' | t }}</h1>
              <p class="mt-3 text-body text-danger" role="alert">{{ 'verify.error' | t }}</p>
              <ng-container *ngTemplateOutlet="again" />
            }
            @default {
              <h1 class="text-heading-md">{{ 'verify.title' | t }}</h1>
              <p class="mt-3 text-body">{{ 'verify.intro' | t }}</p>
              <form class="mt-5 flex flex-col gap-2" (submit)="submitCode($event)" novalidate>
                <label for="st-verify-code" class="text-label">{{ 'verify.codeLabel' | t }}</label>
                <div class="flex flex-col gap-3 sm:flex-row">
                  <input
                    stInput
                    id="st-verify-code"
                    name="code"
                    class="font-mono uppercase tracking-widest sm:max-w-72"
                    autocomplete="off"
                    autocapitalize="characters"
                    spellcheck="false"
                    maxlength="20"
                    aria-describedby="st-verify-hint st-verify-error"
                    [attr.aria-invalid]="problem() ? true : null"
                  />
                  <button stButton size="lg" type="submit">{{ 'verify.submit' | t }}</button>
                </div>
                <p id="st-verify-hint" class="text-caption text-ink-muted">
                  {{ 'verify.codeHint' | t }}
                </p>
                <p id="st-verify-error" class="min-h-5 text-body-sm text-danger" role="alert">
                  @if (problem(); as p) {
                    {{ p | t }}
                  }
                </p>
              </form>
              <p class="my-2 text-body-sm text-ink-muted">{{ 'verify.or' | t }}</p>
              <input
                #picker
                type="file"
                accept="application/pdf,.pdf"
                class="sr-only"
                tabindex="-1"
                aria-hidden="true"
                data-pick-pdf
                (change)="pickFile($event)"
              />
              <button stButton variant="secondary" size="lg" type="button" (click)="picker.click()">
                {{ 'verify.pickPdf' | t }}
              </button>
              <p class="mt-2 text-caption text-ink-muted">{{ 'verify.pickHint' | t }}</p>
            }
          }
          <ng-template #again>
            <button stButton variant="secondary" type="button" class="mt-6" (click)="reset()">
              {{ 'verify.again' | t }}
            </button>
          </ng-template>
        </section>
      </main>
    </div>
  `,
})
export class VerifyPage {
  /** From `/verificar/:code`, the certificate's QR target (FR-06-055). */
  readonly code = input<string | undefined>(undefined);

  private readonly api = inject(VerifyApi);
  private readonly router = inject(Router);

  protected readonly view = signal<View>({ kind: 'form', problem: null });
  protected readonly match = computed(() => {
    const v = this.view();
    return v.kind === 'match' ? v.result : null;
  });
  protected readonly byFile = computed(() => {
    const v = this.view();
    return v.kind === 'match' && v.by === 'file';
  });
  protected readonly problem = computed(() => {
    const v = this.view();
    return v.kind === 'form' ? v.problem : null;
  });

  constructor() {
    effect(() => {
      const code = this.code();
      untracked(() => {
        if (code) void this.lookupCode(code);
        else this.view.set({ kind: 'form', problem: null });
      });
    });
  }

  protected format(value: string): string {
    return formatDateTime(value);
  }

  protected submitCode(event: Event): void {
    event.preventDefault();
    const raw = String(new FormData(event.target as HTMLFormElement).get('code') ?? '');
    const code = normalizeSealVerificationCode(raw);
    if (!code) {
      this.view.set({ kind: 'form', problem: 'verify.codeInvalid' });
      return;
    }
    // The URL then matches the QR target, so the result can be shared or reloaded.
    void this.router.navigate(['/verificar', formatVerificationCode(code)]);
  }

  protected async pickFile(event: Event): Promise<void> {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    input.value = '';
    if (!file) return;
    if (file.type !== 'application/pdf' && !file.name.toLowerCase().endsWith('.pdf')) {
      this.view.set({ kind: 'form', problem: 'verify.notPdf' });
      return;
    }
    this.view.set({ kind: 'checking' });
    const outcome = await this.api.byHash(await sha256Hex(file));
    this.view.set({ ...outcome, by: 'file' });
  }

  protected reset(): void {
    if (this.code()) void this.router.navigate(['/verificar']);
    else this.view.set({ kind: 'form', problem: null });
  }

  private async lookupCode(raw: string): Promise<void> {
    const code = normalizeSealVerificationCode(raw);
    if (!code) {
      this.view.set({ kind: 'noMatch' }); // BR-06-05: same answer as a missing code
      return;
    }
    this.view.set({ kind: 'checking' });
    const outcome = await this.api.byCode(code);
    this.view.set({ ...outcome, by: 'code' });
  }
}
