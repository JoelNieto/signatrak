import { ChangeDetectionStrategy, Component, inject, input } from '@angular/core';
import { injectQuery } from '@tanstack/angular-query';
import { EnvelopeWorkspaceQueries } from '@signatrak/web/data-access';

/** A page rendered by the server (FR-03-003), loaded only when its page is on screen. */
@Component({
  selector: 'st-page-image',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'absolute inset-0 block' },
  template: `
    @if (url.data(); as data) {
      <img
        class="size-full select-none"
        draggable="false"
        alt=""
        loading="lazy"
        [src]="data.pageImageUrl"
        (error)="url.refetch()"
      />
    } @else {
      <div class="size-full animate-pulse bg-surface-sunken"></div>
    }
  `,
})
export class PageImage {
  readonly documentId = input.required<string>();
  readonly page = input.required<number>();

  private readonly queries = inject(EnvelopeWorkspaceQueries);
  protected readonly url = injectQuery(() =>
    this.queries.pageImage(this.documentId(), this.page()),
  );
}
