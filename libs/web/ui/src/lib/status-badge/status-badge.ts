import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import type { EnvelopeStatus } from '@signatrak/shared/domain';
import { translate } from '@signatrak/shared/i18n';

type Tone = 'muted' | 'brand' | 'info' | 'success' | 'danger' | 'warning';

/** Fixed colour and icon per state (design system StatusBadge). */
const TONES: Record<EnvelopeStatus, { tone: Tone; icon: string }> = {
  draft: { tone: 'muted', icon: 'file' },
  sent: { tone: 'brand', icon: 'send' },
  viewed: { tone: 'info', icon: 'eye' },
  completed: { tone: 'success', icon: 'check' },
  declined: { tone: 'danger', icon: 'x' },
  expired: { tone: 'warning', icon: 'clock' },
  // FRD-00 open question: Anulado has no status colour yet; it uses the neutral badge.
  voided: { tone: 'muted', icon: 'x' },
};

const TONE_CLASSES: Record<Tone, string> = {
  muted: 'bg-surface-sunken text-ink-muted',
  brand: 'bg-brand-subtle text-brand',
  info: 'bg-info-subtle text-info',
  success: 'bg-success-subtle text-success',
  danger: 'bg-danger-subtle text-danger',
  warning: 'bg-warning-subtle text-warning',
};

/** Lucide-style outline paths, 24 px grid, 2 px stroke. */
const ICONS: Record<string, string> = {
  file: 'M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8zM14 2v6h6',
  send: 'M22 2 11 13M22 2l-7 20-4-9-9-4z',
  eye: 'M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12zM12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6z',
  check: 'M20 6 9 17l-5-5',
  x: 'M18 6 6 18M6 6l12 12',
  clock: 'M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20zM12 6v6l4 2',
};

/** Envelope state as colour, icon and word together — never colour alone. */
@Component({
  selector: 'st-status-badge',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'inline-flex' },
  template: `
    <span
      class="inline-flex items-center gap-1 rounded-pill px-2 py-0.5 text-caption whitespace-nowrap"
      [class]="classes()"
    >
      <svg
        aria-hidden="true"
        width="14"
        height="14"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        stroke-width="2"
        stroke-linecap="round"
        stroke-linejoin="round"
      >
        <path [attr.d]="iconPath()" />
      </svg>
      {{ label() }}
    </span>
  `,
})
export class StatusBadge {
  readonly status = input.required<EnvelopeStatus>();

  protected readonly classes = computed(() => TONE_CLASSES[TONES[this.status()].tone]);
  protected readonly iconPath = computed(() => ICONS[TONES[this.status()].icon]);
  protected readonly label = computed(() => translate(`envelope.status.${this.status()}`));
}
