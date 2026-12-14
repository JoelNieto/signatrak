import {
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  OnInit,
  signal,
} from '@angular/core';
import {
  describeError,
  MemberSession,
  OrganizationAdmin,
  type ErrorMessage,
} from '@signatrak/web/data-access';
import { ButtonDirective, InputDirective, TranslatePipe } from '@signatrak/web/ui';
import {
  canManageMembers,
  checkBrandColour,
  normalizeHexColour,
  type MemberRole,
} from '@signatrak/shared/domain';
import type { MessageKey } from '@signatrak/shared/i18n';

/** The SignaTrak brand colour (design token), used when the organization has none (XR-09). */
const DEFAULT_COLOUR = 'var(--brand)';

/** The token's hex value, for the native colour picker, which needs one. */
function brandTokenHex(): string {
  const value = getComputedStyle(document.documentElement).getPropertyValue('--brand');
  return normalizeHexColour(value) ?? '#000000';
}

/**
 * "Marca" at /organizacion/marca (FR-02-030..032): logo and brand colour, with
 * a preview of the signer ceremony header and the signer email header.
 */
@Component({
  selector: 'st-brand-page',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ButtonDirective, InputDirective, TranslatePipe],
  template: `
    <div class="mx-auto flex max-w-3xl flex-col gap-5 p-4 sm:p-6">
      <h1 class="text-heading-lg">{{ 'org.brand.title' | t }}</h1>
      @if (!manager()) {
        <p class="text-body text-ink-muted" role="status">{{ 'org.settings.adminsOnly' | t }}</p>
      } @else {
        <p class="text-body text-ink-muted">{{ 'org.brand.intro' | t }}</p>

        <section
          class="flex flex-col gap-3 rounded-lg border border-line bg-surface p-5 sm:p-6"
          aria-labelledby="st-br-logo"
        >
          <h2 id="st-br-logo" class="text-heading-md">{{ 'org.brand.logo' | t }}</h2>
          @if (logoUrl(); as url) {
            <img
              [src]="url"
              [alt]="'org.brand.logoAlt' | t: { organizacion: orgName() }"
              class="h-12 w-auto self-start"
              data-logo
            />
          } @else {
            <p class="text-body-sm text-ink-muted">{{ 'org.brand.noLogo' | t }}</p>
          }
          <p id="st-br-logo-hint" class="text-caption text-ink-muted">
            {{ 'org.brand.logoHint' | t }}
          </p>
          <div class="flex flex-wrap gap-2">
            <label stButton variant="secondary" class="cursor-pointer">
              {{ 'org.brand.upload' | t }}
              <input
                type="file"
                accept="image/png,image/jpeg"
                class="sr-only"
                aria-describedby="st-br-logo-hint"
                (change)="upload($event)"
              />
            </label>
            @if (logoUrl()) {
              <button
                stButton
                variant="quiet"
                type="button"
                [disabled]="busy()"
                (click)="removeLogo()"
              >
                {{ 'org.brand.removeLogo' | t }}
              </button>
            }
          </div>
          <p class="min-h-5 text-body-sm text-danger" role="alert">
            @if (logoProblem(); as p) {
              {{ p.key | t: p.params }}
            }
          </p>
        </section>

        <form
          class="flex flex-col gap-3 rounded-lg border border-line bg-surface p-5 sm:p-6"
          (submit)="saveColour($event)"
          novalidate
        >
          <h2 class="text-heading-md">{{ 'org.brand.colour' | t }}</h2>
          <p id="st-br-colour-hint" class="text-caption text-ink-muted">
            {{ 'org.brand.colourHint' | t }}
          </p>
          <div class="flex flex-wrap items-center gap-3">
            <input
              type="color"
              class="h-10 w-14 cursor-pointer rounded-md border border-line focus-ring"
              [value]="colourOrDefault()"
              [attr.aria-label]="'org.brand.colour' | t"
              (input)="pick($event)"
            />
            <label for="st-br-colour" class="sr-only">{{ 'org.brand.colour' | t }}</label>
            <input
              stInput
              id="st-br-colour"
              class="w-32 font-mono"
              maxlength="7"
              [value]="colour() ?? ''"
              [placeholder]="'#RRGGBB'"
              [attr.aria-invalid]="colourProblem() ? true : null"
              aria-describedby="st-br-colour-hint st-br-colour-status"
              (input)="pick($event)"
            />
            <button stButton variant="quiet" size="sm" type="button" (click)="colour.set(null)">
              {{ 'org.brand.useDefault' | t }}
            </button>
          </div>
          <p
            id="st-br-colour-status"
            class="min-h-5 text-body-sm"
            role="status"
            [class.text-danger]="colourProblem()"
          >
            @if (colourProblem(); as p) {
              {{ p.key | t: p.params }}
            } @else if (saved()) {
              {{ 'org.brand.saved' | t }}
            }
          </p>

          <h3 class="text-label">{{ 'org.brand.preview' | t }}</h3>
          <div class="grid gap-3 sm:grid-cols-2" data-preview>
            <figure class="overflow-hidden rounded-md border border-line">
              <div
                class="flex h-14 items-center justify-between gap-3 border-t-4 bg-surface px-4"
                [style.border-top-color]="previewColour()"
              >
                <span class="flex min-w-0 items-center gap-2">
                  @if (logoUrl(); as url) {
                    <img [src]="url" alt="" class="h-7 w-auto" />
                  }
                  <span class="truncate text-label">{{ orgName() }}</span>
                </span>
                <img src="/logos/signatrak-mark-color.svg" alt="SignaTrak" class="h-7 w-auto" />
              </div>
              <figcaption class="bg-surface-sunken px-4 py-2 text-caption text-ink-muted">
                {{ 'org.brand.previewCeremony' | t }}
              </figcaption>
            </figure>
            <figure class="overflow-hidden rounded-md border border-line">
              <div class="h-2" [style.background-color]="previewColour()"></div>
              <div class="flex flex-col gap-2 bg-surface p-4">
                @if (logoUrl(); as url) {
                  <img [src]="url" alt="" class="h-6 w-auto self-start" />
                }
                <p class="text-body-sm">
                  {{ 'org.brand.previewEmailText' | t: { organizacion: orgName() } }}
                </p>
              </div>
              <figcaption class="bg-surface-sunken px-4 py-2 text-caption text-ink-muted">
                {{ 'org.brand.previewEmail' | t }}
              </figcaption>
            </figure>
          </div>
          <div>
            <button stButton type="submit" [loading]="busy()">{{ 'org.brand.save' | t }}</button>
          </div>
        </form>
      }
    </div>
  `,
})
export class BrandPage implements OnInit {
  private readonly admin = inject(OrganizationAdmin);
  private readonly session = inject(MemberSession);

  protected readonly orgName = signal('');
  protected readonly logoUrl = signal<string | null>(null);
  /** The colour being edited; null means the SignaTrak colour. */
  protected readonly colour = signal<string | null>(null);
  protected readonly busy = signal(false);
  protected readonly saved = signal(false);
  protected readonly logoProblem = signal<ErrorMessage | null>(null);
  private readonly serverProblem = signal<ErrorMessage | null>(null);

  protected readonly manager = computed(() => {
    const m = this.session.member();
    const role = m?.organizations.find((o) => o.id === m.activeOrganizationId)?.role;
    return !!role && canManageMembers(role as MemberRole);
  });
  protected readonly colourOrDefault = computed(
    () => normalizeHexColour(this.colour() ?? '') ?? brandTokenHex(),
  );
  /** FR-02-031: explained before saving; the server checks again. */
  protected readonly colourProblem = computed<ErrorMessage | null>(() => {
    const c = this.colour();
    if (c) {
      const checked = checkBrandColour(c);
      if (!checked.ok) return { key: `error.${checked.problem}` as MessageKey, params: {} };
    }
    return this.serverProblem();
  });
  /** FR-02-032: an unusable colour previews as the SignaTrak one, as signers would see it. */
  protected readonly previewColour = computed(() => {
    const c = this.colour();
    const checked = c ? checkBrandColour(c) : null;
    return checked?.ok ? checked.colour : DEFAULT_COLOUR;
  });

  async ngOnInit(): Promise<void> {
    if (!this.manager()) return;
    try {
      const org = await this.admin.organization();
      this.orgName.set(org.name);
      this.logoUrl.set(org.logoUrl ?? null);
      this.colour.set(org.brandColour ?? null);
    } catch (error) {
      this.logoProblem.set(describeError(error));
    }
  }

  protected pick(event: Event): void {
    const value = (event.target as HTMLInputElement).value.trim();
    this.colour.set(value || null);
    this.saved.set(false);
    this.serverProblem.set(null);
  }

  protected async saveColour(event: Event): Promise<void> {
    event.preventDefault();
    if (this.colourProblem()) return;
    this.busy.set(true);
    this.saved.set(false);
    try {
      const org = await this.admin.updateBranding(this.colour());
      this.colour.set(org.brandColour ?? null);
      this.saved.set(true);
    } catch (error) {
      this.serverProblem.set(describeError(error));
    } finally {
      this.busy.set(false);
    }
  }

  protected async upload(event: Event): Promise<void> {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    input.value = '';
    if (!file) return;
    this.logoProblem.set(null);
    if (file.size > 1024 * 1024) {
      this.logoProblem.set({ key: 'error.logoTooLarge', params: {} });
      return;
    }
    this.busy.set(true);
    try {
      this.logoUrl.set(await this.admin.uploadLogo(file));
    } catch (error) {
      this.logoProblem.set(describeError(error));
    } finally {
      this.busy.set(false);
    }
  }

  protected async removeLogo(): Promise<void> {
    this.busy.set(true);
    this.logoProblem.set(null);
    try {
      await this.admin.removeLogo();
      this.logoUrl.set(null);
    } catch (error) {
      this.logoProblem.set(describeError(error));
    } finally {
      this.busy.set(false);
    }
  }
}
