import {
  ChangeDetectionStrategy,
  Component,
  effect,
  ElementRef,
  input,
  output,
  viewChild,
} from '@angular/core';

/**
 * Modal dialog on the native `<dialog>` element: focus trap, Escape to close
 * and the backdrop come from the browser.
 * `<st-dialog [open]="x()" (closed)="x.set(false)" heading="…">…</st-dialog>`
 */
@Component({
  selector: 'st-dialog',
  changeDetection: ChangeDetectionStrategy.OnPush,
  // No box of its own: a closed dialog takes no gap in a flex column, an open one is in the top layer.
  host: { class: 'contents' },
  template: `
    <dialog
      #dialog
      class="m-auto max-h-[calc(100dvh-2rem)] overflow-y-auto rounded-lg border border-line bg-surface p-0 text-ink shadow-float backdrop:bg-ink/40"
      [class]="
        size() === 'wide' ? 'w-[min(72rem,calc(100vw-2rem))]' : 'w-[min(32rem,calc(100vw-2rem))]'
      "
      [attr.aria-labelledby]="'dlg-' + id"
      (close)="closed.emit()"
    >
      <div class="flex flex-col gap-4 p-6">
        <h2 class="text-heading-md" [id]="'dlg-' + id">{{ heading() }}</h2>
        <ng-content />
      </div>
    </dialog>
  `,
})
export class DialogComponent {
  private static next = 0;
  protected readonly id = DialogComponent.next++;
  readonly open = input(false);
  readonly heading = input.required<string>();
  /** `wide` for a form that needs room (72 rem), e.g. the recipients list in the field editor. */
  readonly size = input<'default' | 'wide'>('default');
  readonly closed = output<void>();
  private readonly dialog = viewChild.required<ElementRef<HTMLDialogElement>>('dialog');

  constructor() {
    effect(() => {
      const el = this.dialog().nativeElement;
      if (this.open() && !el.open) el.showModal();
      if (!this.open() && el.open) el.close();
    });
  }
}
