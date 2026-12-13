import { Directive, computed, input } from '@angular/core';

export type ButtonVariant = 'primary' | 'secondary' | 'quiet' | 'danger';
export type ButtonSize = 'sm' | 'md' | 'lg';

const VARIANTS: Record<ButtonVariant, string> = {
  primary: 'bg-brand text-on-brand hover:bg-brand-hover',
  secondary: 'bg-surface text-ink border border-line-control hover:bg-surface-raised',
  quiet: 'bg-transparent text-brand hover:bg-brand-subtle',
  danger: 'bg-danger text-surface hover:opacity-90',
};

const SIZES: Record<ButtonSize, string> = {
  sm: 'h-9 px-3 text-label',
  md: 'h-11 px-4 text-label',
  lg: 'h-13 px-6 text-body font-medium',
};

/**
 * `<button stButton variant="primary">Enviar sobre</button>`
 * One primary per view; verb-first, sentence case (design system Button).
 * While `loading`, the button is disabled so an action is never sent twice.
 */
@Directive({
  selector: 'button[stButton], a[stButton], label[stButton]',
  host: {
    '[class]': 'classes()',
    '[attr.disabled]': 'loading() || disabled() ? "" : null',
    '[attr.aria-busy]': 'loading() || null',
  },
})
export class ButtonDirective {
  readonly variant = input<ButtonVariant>('primary');
  readonly size = input<ButtonSize>('md');
  readonly loading = input(false);
  readonly disabled = input(false);

  protected readonly classes = computed(
    () =>
      `inline-flex items-center justify-center gap-2 rounded-md transition-colors focus-ring cursor-pointer disabled:cursor-not-allowed disabled:opacity-50 ${VARIANTS[this.variant()]} ${SIZES[this.size()]}`,
  );
}
