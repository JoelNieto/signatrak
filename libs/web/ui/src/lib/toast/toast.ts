import { ChangeDetectionStrategy, Component, inject, Injectable, signal } from '@angular/core';
import { IconComponent } from '../icon/icon';
import { TranslatePipe } from '../i18n/t.pipe';

export interface Toast {
  id: number;
  text: string;
  tone: 'success' | 'info';
}

/** How long a confirmation stays up (navigation audit, motion: toasts). */
export const TOAST_MS = 5000;

/**
 * Short confirmations ("Enviamos el sobre…") that do not need an answer.
 * Errors stay inline next to what failed.
 */
@Injectable({ providedIn: 'root' })
export class ToastService {
  private next = 0;
  readonly toasts = signal<readonly Toast[]>([]);

  show(text: string, tone: Toast['tone'] = 'success'): void {
    const toast = { id: this.next++, text, tone };
    this.toasts.update((list) => [...list.slice(-2), toast]);
    setTimeout(() => this.dismiss(toast.id), TOAST_MS);
  }

  dismiss(id: number): void {
    this.toasts.update((list) => list.filter((t) => t.id !== id));
  }
}

/** Where toasts appear: bottom right (above the phone's tab bar), announced politely. */
@Component({
  selector: 'st-toasts',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [IconComponent, TranslatePipe],
  host: {
    class:
      'pointer-events-none fixed right-4 bottom-20 z-40 flex w-[min(24rem,calc(100vw-2rem))] flex-col gap-2 md:bottom-6',
    role: 'status',
    'aria-live': 'polite',
  },
  template: `
    @for (t of service.toasts(); track t.id) {
      <div
        class="pointer-events-auto flex items-start gap-3 rounded-md border bg-surface px-4 py-3 text-body-sm shadow-float"
        [class]="t.tone === 'success' ? 'border-success' : 'border-line'"
        data-toast
      >
        <st-icon
          [name]="t.tone === 'success' ? 'check-circle' : 'alert'"
          [class]="t.tone === 'success' ? 'text-success' : 'text-ink-muted'"
        />
        <p class="flex-1">{{ t.text }}</p>
        <button
          type="button"
          class="-m-1 grid size-7 place-items-center rounded-sm text-ink-muted focus-ring hover:text-ink"
          [attr.aria-label]="'action.close' | t"
          (click)="service.dismiss(t.id)"
        >
          <st-icon name="x" />
        </button>
      </div>
    }
  `,
})
export class ToastsComponent {
  protected readonly service = inject(ToastService);
}
