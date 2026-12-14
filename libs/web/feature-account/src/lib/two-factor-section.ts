import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { NgTemplateOutlet } from '@angular/common';
import QRCode from 'qrcode';
import { AccountProfile, AccountSecurity, MemberSession } from '@signatrak/web/data-access';
import { ButtonDirective, InputDirective, TranslatePipe } from '@signatrak/web/ui';
import type { MessageKey } from '@signatrak/shared/i18n';
import { problemOf, type Problem } from './profile-errors';

type Step =
  | { kind: 'idle'; note: MessageKey | null }
  | { kind: 'password' }
  | { kind: 'scan'; qr: string; secret: string; codes: string[] }
  | { kind: 'verify'; action: 'disable' | 'regenerate' }
  | { kind: 'codes'; codes: string[] };

/**
 * FR-01-020..022: turn the second factor on (password, scan, confirm one
 * code, keep the 10 recovery codes), off, or make new recovery codes. The last
 * two need the password and a current code.
 */
@Component({
  selector: 'st-two-factor-section',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ButtonDirective, InputDirective, NgTemplateOutlet, TranslatePipe],
  template: `
    <section
      class="rounded-lg border border-line bg-surface p-5 sm:p-6"
      aria-labelledby="st-tf-title"
    >
      <h2 id="st-tf-title" class="text-heading-md">{{ 'profile.mfa.title' | t }}</h2>
      @switch (step().kind) {
        @case ('password') {
          <form class="mt-4 flex flex-col gap-2" (submit)="start($event)" novalidate>
            <label for="st-tf-password" class="text-label">{{
              'profile.mfa.passwordPrompt' | t
            }}</label>
            <input
              stInput
              id="st-tf-password"
              name="password"
              type="password"
              autocomplete="current-password"
            />
            <ng-container *ngTemplateOutlet="status" />
            <div class="flex gap-3">
              <button stButton type="submit" [loading]="busy()">
                {{ 'profile.continue' | t }}
              </button>
              <button stButton variant="quiet" type="button" (click)="cancel()">
                {{ 'profile.cancel' | t }}
              </button>
            </div>
          </form>
        }
        @case ('scan') {
          @if (scan(); as s) {
            <p class="mt-3 text-body">{{ 'profile.mfa.scan' | t }}</p>
            <img
              [src]="s.qr"
              [alt]="'profile.mfa.qrAlt' | t"
              width="192"
              height="192"
              class="mt-3 size-48 rounded-md border border-line bg-white p-2"
            />
            <p class="mt-2 font-mono text-body-sm break-all" data-secret>{{ s.secret }}</p>
            <form class="mt-4 flex flex-col gap-2" (submit)="confirm($event)" novalidate>
              <label for="st-tf-code" class="text-label">{{
                'profile.mfa.confirmPrompt' | t
              }}</label>
              <input
                stInput
                id="st-tf-code"
                name="code"
                inputmode="numeric"
                maxlength="6"
                autocomplete="one-time-code"
                class="font-mono tracking-widest sm:max-w-48"
              />
              <ng-container *ngTemplateOutlet="status" />
              <div class="flex gap-3">
                <button stButton type="submit" [loading]="busy()">
                  {{ 'profile.mfa.confirm' | t }}
                </button>
                <button stButton variant="quiet" type="button" (click)="cancel()">
                  {{ 'profile.cancel' | t }}
                </button>
              </div>
            </form>
          }
        }
        @case ('verify') {
          <form class="mt-4 flex flex-col gap-3" (submit)="verify($event)" novalidate>
            <p class="text-body">{{ 'profile.mfa.needsCode' | t }}</p>
            <div class="flex flex-col gap-1">
              <label for="st-tf-vpass" class="text-label">{{ 'auth.field.password' | t }}</label>
              <input
                stInput
                id="st-tf-vpass"
                name="password"
                type="password"
                autocomplete="current-password"
              />
            </div>
            <div class="flex flex-col gap-1">
              <label for="st-tf-vcode" class="text-label">{{ 'profile.mfa.codeLabel' | t }}</label>
              <input
                stInput
                id="st-tf-vcode"
                name="code"
                inputmode="numeric"
                maxlength="6"
                autocomplete="one-time-code"
                class="font-mono tracking-widest sm:max-w-48"
              />
            </div>
            <ng-container *ngTemplateOutlet="status" />
            <div class="flex gap-3">
              <button
                stButton
                [variant]="verifying() === 'disable' ? 'danger' : 'primary'"
                type="submit"
                [loading]="busy()"
              >
                {{
                  (verifying() === 'disable' ? 'profile.mfa.disable' : 'profile.mfa.regenerate') | t
                }}
              </button>
              <button stButton variant="quiet" type="button" (click)="cancel()">
                {{ 'profile.cancel' | t }}
              </button>
            </div>
          </form>
        }
        @case ('codes') {
          <h3 class="mt-4 text-label">{{ 'profile.mfa.codesTitle' | t }}</h3>
          <p class="mt-1 text-body-sm text-ink-muted">{{ 'auth.mfa.recoveryHint' | t }}</p>
          <ul class="mt-3 grid grid-cols-2 gap-2 font-mono text-body-sm" data-recovery-codes>
            @for (c of codes(); track c) {
              <li class="rounded-sm bg-surface-sunken px-2 py-1">{{ c }}</li>
            }
          </ul>
          <div class="mt-4 flex gap-3">
            <button stButton variant="secondary" type="button" (click)="download()">
              {{ 'profile.mfa.download' | t }}
            </button>
            <button stButton type="button" (click)="cancel()">{{ 'profile.mfa.done' | t }}</button>
          </div>
        }
        @default {
          <p class="mt-3 text-body" data-mfa-state>
            {{ (enabled() ? 'profile.mfa.on' : 'profile.mfa.off') | t }}
          </p>
          @if (note(); as n) {
            <p class="mt-2 text-body-sm text-ink-muted" role="status">{{ n | t }}</p>
          }
          <div class="mt-4 flex flex-wrap gap-3">
            @if (enabled()) {
              <button stButton variant="secondary" type="button" (click)="ask('regenerate')">
                {{ 'profile.mfa.regenerate' | t }}
              </button>
              <button stButton variant="quiet" type="button" (click)="ask('disable')">
                {{ 'profile.mfa.disable' | t }}
              </button>
            } @else {
              <button stButton type="button" (click)="step.set({ kind: 'password' })">
                {{ 'profile.mfa.enable' | t }}
              </button>
            }
          </div>
        }
      }
      <ng-template #status>
        <p class="min-h-5 text-body-sm text-danger" role="alert">
          @if (problem(); as p) {
            {{ p.key | t: p.params }}
          }
        </p>
      </ng-template>
    </section>
  `,
})
export class TwoFactorSection {
  private readonly security = inject(AccountSecurity);
  private readonly profile = inject(AccountProfile);
  private readonly member = inject(MemberSession).member;

  protected readonly step = signal<Step>({ kind: 'idle', note: null });
  protected readonly busy = signal(false);
  protected readonly problem = signal<Problem | null>(null);
  protected readonly enabled = computed(() => this.member()?.twoFactorEnabled ?? false);
  protected readonly note = computed(() => {
    const s = this.step();
    return s.kind === 'idle' ? s.note : null;
  });
  protected readonly scan = computed(() => {
    const s = this.step();
    return s.kind === 'scan' ? s : null;
  });
  protected readonly codes = computed(() => {
    const s = this.step();
    return s.kind === 'codes' ? s.codes : [];
  });
  protected readonly verifying = computed(() => {
    const s = this.step();
    return s.kind === 'verify' ? s.action : null;
  });

  protected ask(action: 'disable' | 'regenerate'): void {
    this.problem.set(null);
    this.step.set({ kind: 'verify', action });
  }

  protected cancel(): void {
    this.problem.set(null);
    this.step.set({ kind: 'idle', note: null });
  }

  protected async start(event: Event): Promise<void> {
    event.preventDefault();
    const password = this.field(event, 'password', false);
    await this.run(async () => {
      const { totpURI, backupCodes } = await this.security.enableTwoFactor(password);
      const secret = new URL(totpURI).searchParams.get('secret') ?? '';
      const qr = await QRCode.toDataURL(totpURI, { margin: 0, width: 192 });
      this.step.set({ kind: 'scan', qr, secret, codes: backupCodes });
    });
  }

  protected async confirm(event: Event): Promise<void> {
    event.preventDefault();
    const s = this.scan();
    if (!s) return;
    const code = this.field(event, 'code');
    await this.run(async () => {
      await this.security.confirmTwoFactor(code);
      this.profile.setTwoFactor(true);
      this.step.set({ kind: 'codes', codes: s.codes });
    });
  }

  protected async verify(event: Event): Promise<void> {
    event.preventDefault();
    const action = this.verifying();
    const password = this.field(event, 'password', false);
    const code = this.field(event, 'code');
    await this.run(async () => {
      if (action === 'disable') {
        await this.security.disableTwoFactor(password, code);
        this.profile.setTwoFactor(false);
        this.step.set({ kind: 'idle', note: 'profile.mfa.disabled' });
      } else {
        const { backupCodes } = await this.security.newRecoveryCodes(password, code);
        this.step.set({ kind: 'codes', codes: backupCodes });
      }
    });
  }

  protected download(): void {
    const blob = new Blob([`${this.codes().join('\n')}\n`], { type: 'text/plain' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'signatrak-recovery-codes.txt';
    a.click();
    URL.revokeObjectURL(url);
  }

  private field(event: Event, name: string, trim = true): string {
    const raw = String(new FormData(event.target as HTMLFormElement).get(name) ?? '');
    return trim ? raw.replace(/\s/g, '') : raw;
  }

  private async run(work: () => Promise<void>): Promise<void> {
    this.busy.set(true);
    this.problem.set(null);
    try {
      await work();
    } catch (error) {
      this.problem.set(problemOf(error));
    } finally {
      this.busy.set(false);
    }
  }
}
