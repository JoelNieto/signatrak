import {
  afterNextRender,
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  ElementRef,
  inject,
  signal,
  viewChild,
} from '@angular/core';
import { TranslatePipe } from '@signatrak/web/ui';
import { DOCS_CONTENT } from './guides';

/** What Scalar's standalone bundle puts on `window` (FR-08-067). */
interface ScalarGlobal {
  createApiReference(element: HTMLElement, config: Record<string, unknown>): { destroy(): void };
}

declare global {
  interface Window {
    Scalar?: ScalarGlobal;
  }
}

let loading: Promise<ScalarGlobal> | null = null;

/** Loads our own copy of Scalar once; no third-party script runs on this origin. */
function loadScalar(): Promise<ScalarGlobal> {
  if (window.Scalar) return Promise.resolve(window.Scalar);
  loading ??= new Promise<ScalarGlobal>((resolve, reject) => {
    const script = document.createElement('script');
    script.src = `${DOCS_CONTENT}/scalar/standalone.js`;
    script.async = true;
    script.onload = () => (window.Scalar ? resolve(window.Scalar) : reject(new Error('Scalar')));
    script.onerror = () => {
      loading = null;
      reject(new Error('Scalar'));
    };
    document.head.appendChild(script);
  });
  return loading;
}

/**
 * Scalar's colours and fonts mapped to the design-system tokens, which already
 * follow light and dark (libs/web/ui/src/styles/tokens.css).
 */
const SCALAR_THEME = `
.light-mode, .dark-mode {
  --scalar-color-1: var(--ink);
  --scalar-color-2: var(--ink-muted);
  --scalar-color-3: var(--ink-muted);
  --scalar-color-accent: var(--brand);
  --scalar-background-1: var(--surface);
  --scalar-background-2: var(--surface-raised);
  --scalar-background-3: var(--surface-sunken);
  --scalar-background-accent: var(--brand-subtle);
  --scalar-border-color: var(--line);
  --scalar-color-green: var(--success);
  --scalar-color-red: var(--danger);
  --scalar-color-yellow: var(--warning);
  --scalar-color-blue: var(--info);
  --scalar-color-orange: var(--warning);
  --scalar-color-purple: var(--brand);
  --scalar-button-1: var(--brand);
  --scalar-button-1-color: var(--on-brand);
  --scalar-button-1-hover: var(--brand-hover);
}
:root, .scalar-app {
  --scalar-font: var(--font-sans);
  --scalar-font-code: var(--font-mono);
  --scalar-radius: var(--radius-sm);
  --scalar-radius-lg: var(--radius-md);
  --scalar-radius-xl: var(--radius-lg);
}
.scalar-app .t-doc__header, .scalar-app .api-reference-toolbar { display: none; }
`;

/**
 * `/docs/api` (FR-08-067, D11): the reference generated from
 * `/v1/openapi.json`, with Spanish descriptions and curl and Node examples.
 */
@Component({
  selector: 'st-api-reference-page',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [TranslatePipe],
  host: { class: 'flex flex-1 flex-col' },
  template: `
    @if (failed()) {
      <p class="p-6 text-body text-danger" role="alert">{{ 'docs.loadFailed' | t }}</p>
    } @else if (!ready()) {
      <p class="p-6 text-body text-ink-muted" role="status">{{ 'docs.loading' | t }}</p>
    }
    <div #host class="flex-1" data-api-reference></div>
  `,
})
export class ApiReferencePage {
  private readonly host = viewChild.required<ElementRef<HTMLElement>>('host');
  protected readonly ready = signal(false);
  protected readonly failed = signal(false);

  constructor() {
    const destroyRef = inject(DestroyRef);
    afterNextRender(async () => {
      try {
        const scalar = await loadScalar();
        if (destroyRef.destroyed) return;
        const instance = scalar.createApiReference(this.host().nativeElement, {
          url: '/v1/openapi.json',
          localization: { locale: 'es' },
          theme: 'none',
          customCss: SCALAR_THEME,
          hideDarkModeToggle: true,
          hideClientButton: true,
          showDeveloperTools: 'never',
          authentication: { preferredSecurityScheme: 'apiKey' },
          telemetry: false,
          agent: { disabled: true },
          documentDownloadType: 'json',
          defaultHttpClient: { targetKey: 'shell', clientKey: 'curl' },
          // Paths start at /v1 on this origin (the web app proxies it to the REST API).
          servers: [{ url: window.location.origin, description: 'SignaTrak' }],
        });
        destroyRef.onDestroy(() => instance.destroy());
        this.ready.set(true);
      } catch {
        this.failed.set(true);
      }
    });
  }
}
