import { signal } from '@angular/core';

/** One pending confirmation per view, rendered with <st-dialog>. */
export class Confirmation {
  readonly pending = signal<{
    message: string;
    confirmLabel: string;
    run: () => Promise<void>;
  } | null>(null);
  readonly busy = signal(false);

  ask(message: string, confirmLabel: string, run: () => Promise<void>): void {
    this.pending.set({ message, confirmLabel, run });
  }

  async confirm(): Promise<void> {
    const p = this.pending();
    if (!p) return;
    this.busy.set(true);
    try {
      await p.run();
    } finally {
      this.busy.set(false);
      this.pending.set(null);
    }
  }

  cancel(): void {
    this.pending.set(null);
  }
}
