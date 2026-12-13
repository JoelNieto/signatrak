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
  template: `
    <dialog
      #dialog
      class="m-auto w-[min(32rem,calc(100vw-2rem))] rounded-lg border border-line bg-surface p-0 text-ink shadow-float backdrop:bg-ink/40"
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
