import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  ElementRef,
  inject,
  input,
  output,
  signal,
  viewChild,
} from '@angular/core';
import {
  defaultInitials,
  LIMITS,
  validateSignatureImage,
  type SignatureFont,
} from '@signatrak/shared/domain';
import { ButtonDirective, DialogComponent, InputDirective, TranslatePipe } from '@signatrak/web/ui';
import {
  SigningApi,
  SigningApiError,
  type AdoptedSignature,
  type SignatureKind,
  type SignatureMethod,
} from '../signing-api';
import { errorMessage, type Message } from '../signing-messages';
import {
  bytesToBase64,
  canvasPng,
  inkColour,
  loadSignatureFonts,
  SIGNATURE_FONT_FAMILIES,
  SIGNATURE_FONTS,
  typedSignaturePng,
} from './signature-image';

const METHODS: {
  value: SignatureMethod;
  label: 'sign.adopt.type' | 'sign.adopt.draw' | 'sign.adopt.upload';
}[] = [
  { value: 'type', label: 'sign.adopt.type' },
  { value: 'draw', label: 'sign.adopt.draw' },
  { value: 'upload', label: 'sign.adopt.upload' },
];

/**
 * Adoptar firma (FR-04-030, FR-04-031): draw, type in one of three handwriting
 * fonts, or upload a PNG/JPG. Typing comes first: it is the keyboard and
 * screen-reader path (FR-04-051). The adopted image is then used for the field
 * that opened the dialog.
 */
@Component({
  selector: 'st-adopt-signature-dialog',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ButtonDirective, DialogComponent, InputDirective, TranslatePipe],
  template: `
    <st-dialog
      [open]="open()"
      [heading]="(kind() === 'initials' ? 'sign.adopt.initials' : 'sign.adopt.signature') | t"
      (closed)="closed.emit()"
    >
      @if (open()) {
        <p class="text-body-sm text-ink-muted">{{ 'sign.adopt.intro' | t }}</p>
        <div class="grid grid-cols-3 gap-1 rounded-md bg-surface-sunken p-1" role="tablist">
          @for (m of methods; track m.value) {
            <button
              type="button"
              role="tab"
              class="h-11 rounded-sm text-label focus-ring"
              [class]="method() === m.value ? 'bg-surface text-ink shadow-float' : 'text-ink-muted'"
              [attr.aria-selected]="method() === m.value"
              [attr.tabindex]="method() === m.value ? 0 : -1"
              (click)="choose(m.value)"
              (keydown)="onTabKey($event)"
            >
              {{ m.label | t }}
            </button>
          }
        </div>

        <div role="tabpanel">
          @switch (method()) {
            @case ('type') {
              <label class="flex flex-col gap-1">
                <span class="text-label">
                  {{
                    (kind() === 'initials' ? 'sign.adopt.typeInitials' : 'sign.adopt.typeName') | t
                  }}
                </span>
                <input
                  stInput
                  type="text"
                  maxlength="100"
                  autocomplete="off"
                  [value]="typed()"
                  (input)="typed.set($any($event.target).value)"
                />
              </label>
              <fieldset class="mt-4 flex flex-col gap-2">
                <legend class="mb-1 text-label">{{ 'sign.adopt.style' | t }}</legend>
                @for (f of fonts; track f) {
                  <label
                    class="flex min-h-14 cursor-pointer items-center gap-3 rounded-md border px-3"
                    [class]="font() === f ? 'border-brand bg-brand-subtle' : 'border-line'"
                  >
                    <input
                      type="radio"
                      name="signature-font"
                      class="size-5 accent-brand"
                      [value]="f"
                      [checked]="font() === f"
                      (change)="font.set(f)"
                    />
                    <span
                      class="overflow-hidden whitespace-nowrap px-2 py-1 text-ink"
                      [style.font-family]="fontFamily(f)"
                      [style.font-size.px]="30"
                      >{{ typed() || '—' }}</span
                    >
                  </label>
                }
              </fieldset>
            }
            @case ('draw') {
              <p class="text-body-sm text-ink-muted" [id]="'draw-hint-' + kind()">
                {{ 'sign.adopt.drawHint' | t }}
              </p>
              <canvas
                #pad
                class="mt-2 h-40 w-full touch-none rounded-md border border-line-control bg-surface"
                role="img"
                [attr.aria-label]="'sign.adopt.drawArea' | t"
                [attr.aria-describedby]="'draw-hint-' + kind()"
                (pointerdown)="startStroke($event)"
                (pointermove)="moveStroke($event)"
                (pointerup)="endStroke()"
                (pointercancel)="endStroke()"
              ></canvas>
              <button
                stButton
                variant="quiet"
                type="button"
                class="mt-2"
                [disabled]="strokes() === 0"
                (click)="clearPad()"
              >
                {{ 'sign.adopt.clearDrawing' | t }}
              </button>
            }
            @case ('upload') {
              <label class="flex flex-col gap-1">
                <span class="text-label">{{ 'sign.adopt.upload' | t }}</span>
                <input
                  type="file"
                  accept="image/png,image/jpeg"
                  class="text-body-sm file:mr-3 file:h-11 file:rounded-md file:border file:border-line-control file:bg-surface file:px-3"
                  (change)="pick($event)"
                />
                <span class="text-caption text-ink-muted">{{ 'sign.adopt.uploadHint' | t }}</span>
              </label>
              @if (uploadPreview(); as src) {
                <img
                  [src]="src"
                  alt=""
                  class="mt-3 h-24 w-full rounded-md border border-line object-contain"
                />
              }
            }
          }
        </div>

        @if (error(); as e) {
          <p class="text-body-sm text-danger" role="alert">{{ e.key | t: e.params }}</p>
        }
        <div class="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <button stButton variant="secondary" size="lg" type="button" (click)="closed.emit()">
            {{ 'sign.back' | t }}
          </button>
          <button stButton size="lg" type="button" [loading]="busy()" (click)="adopt()">
            {{ 'sign.adopt.submit' | t }}
          </button>
        </div>
      }
    </st-dialog>
  `,
})
export class AdoptSignatureDialog {
  readonly open = input(false);
  readonly kind = input.required<SignatureKind>();
  readonly signerName = input.required<string>();
  readonly initials = input.required<string>();
  readonly adopted = output<AdoptedSignature>();
  /** A refusal the page must handle (link stopped working, session ended). */
  readonly failed = output<SigningApiError>();
  readonly closed = output<void>();

  private readonly api = inject(SigningApi);
  private readonly pad = viewChild<ElementRef<HTMLCanvasElement>>('pad');

  protected readonly methods = METHODS;
  protected readonly fonts = SIGNATURE_FONTS;
  protected readonly method = signal<SignatureMethod>('type');
  protected readonly typed = signal('');
  protected readonly font = signal<SignatureFont>('dancing-script');
  protected readonly strokes = signal(0);
  protected readonly upload = signal<Uint8Array | null>(null);
  protected readonly uploadPreview = signal<string | null>(null);
  protected readonly busy = signal(false);
  protected readonly error = signal<Message | null>(null);
  private drawing = false;

  protected readonly typedDefault = computed(() =>
    // FR-04-031: typed initials default to the first letters of the name.
    this.kind() === 'initials'
      ? this.initials() || defaultInitials(this.signerName())
      : this.signerName(),
  );

  constructor() {
    effect(() => {
      if (!this.open()) return;
      this.method.set('type');
      this.typed.set(this.typedDefault());
      this.strokes.set(0);
      this.setUpload(null);
      this.error.set(null);
      void loadSignatureFonts();
    });
  }

  protected fontFamily(font: SignatureFont): string {
    return `"${SIGNATURE_FONT_FAMILIES[font]}", cursive`;
  }

  protected choose(method: SignatureMethod): void {
    this.method.set(method);
    this.error.set(null);
    this.strokes.set(0);
  }

  /** Arrow keys move between the tabs (WAI-ARIA tabs pattern). */
  protected onTabKey(event: KeyboardEvent): void {
    if (event.key !== 'ArrowRight' && event.key !== 'ArrowLeft') return;
    event.preventDefault();
    const i = METHODS.findIndex((m) => m.value === this.method());
    const next =
      METHODS[(i + (event.key === 'ArrowRight' ? 1 : METHODS.length - 1)) % METHODS.length];
    this.choose(next.value);
    const tabs = (event.currentTarget as HTMLElement).parentElement?.querySelectorAll('button');
    tabs?.[METHODS.indexOf(next)]?.focus();
  }

  /* ── Drawing (BR-04-08: at least one stroke) ── */

  private context(): CanvasRenderingContext2D | null {
    const canvas = this.pad()?.nativeElement;
    if (!canvas) return null;
    const ratio = window.devicePixelRatio || 1;
    const width = Math.round(canvas.clientWidth * ratio);
    const height = Math.round(canvas.clientHeight * ratio);
    if (canvas.width !== width || canvas.height !== height) {
      canvas.width = width;
      canvas.height = height;
    }
    const context = canvas.getContext('2d');
    if (!context) return null;
    context.setTransform(ratio, 0, 0, ratio, 0, 0);
    context.lineWidth = 2.5;
    context.lineCap = 'round';
    context.lineJoin = 'round';
    context.strokeStyle = inkColour();
    return context;
  }

  protected startStroke(event: PointerEvent): void {
    const canvas = event.currentTarget as HTMLCanvasElement;
    const context = this.strokes() === 0 ? this.context() : canvas.getContext('2d');
    if (!context) return;
    canvas.setPointerCapture?.(event.pointerId);
    this.drawing = true;
    context.beginPath();
    context.moveTo(event.offsetX, event.offsetY);
    context.lineTo(event.offsetX + 0.1, event.offsetY + 0.1);
    context.stroke();
    this.strokes.update((n) => n + 1);
    this.error.set(null);
  }

  protected moveStroke(event: PointerEvent): void {
    if (!this.drawing) return;
    const context = (event.currentTarget as HTMLCanvasElement).getContext('2d');
    context?.lineTo(event.offsetX, event.offsetY);
    context?.stroke();
  }

  protected endStroke(): void {
    this.drawing = false;
  }

  protected clearPad(): void {
    const canvas = this.pad()?.nativeElement;
    canvas?.getContext('2d')?.clearRect(0, 0, canvas.width, canvas.height);
    this.strokes.set(0);
  }

  /* ── Upload (BR-04-08: PNG or JPG, at most 2 MB) ── */

  protected async pick(event: Event): Promise<void> {
    const file = (event.target as HTMLInputElement).files?.[0];
    this.error.set(null);
    if (!file) return this.setUpload(null);
    if (file.size > LIMITS.maxSignatureImageBytes) {
      this.setUpload(null);
      this.error.set({ key: 'sign.adopt.tooLarge' });
      return;
    }
    const bytes = new Uint8Array(await file.arrayBuffer());
    if (validateSignatureImage(bytes)) {
      this.setUpload(null);
      this.error.set({ key: 'sign.adopt.wrongType' });
      return;
    }
    this.setUpload(bytes, URL.createObjectURL(file));
  }

  private setUpload(bytes: Uint8Array | null, preview: string | null = null): void {
    const previous = this.uploadPreview();
    if (previous) URL.revokeObjectURL(previous);
    this.upload.set(bytes);
    this.uploadPreview.set(preview);
  }

  /* ── Adopt ── */

  private async image(): Promise<
    { image: string; font?: SignatureFont; typedText?: string } | Message
  > {
    switch (this.method()) {
      case 'type': {
        const text = this.typed().trim();
        if (!text) return { key: 'sign.adopt.typeEmpty' };
        await loadSignatureFonts();
        const image = typedSignaturePng(text, this.font());
        return image ? { image, font: this.font(), typedText: text } : { key: 'sign.error' };
      }
      case 'draw': {
        const canvas = this.pad()?.nativeElement;
        const image = this.strokes() > 0 && canvas ? canvasPng(canvas) : null;
        return image ? { image } : { key: 'sign.adopt.drawEmpty' };
      }
      case 'upload': {
        const bytes = this.upload();
        return bytes ? { image: bytesToBase64(bytes) } : { key: 'sign.adopt.uploadEmpty' };
      }
    }
  }

  protected async adopt(): Promise<void> {
    this.error.set(null);
    const body = await this.image();
    if ('key' in body) {
      this.error.set(body);
      return;
    }
    this.busy.set(true);
    try {
      this.adopted.emit(
        await this.api.adoptSignature(this.kind(), { method: this.method(), ...body }),
      );
    } catch (error) {
      if (
        error instanceof SigningApiError &&
        (error.linkProblem || error.reason === 'sessionRequired')
      ) {
        this.failed.emit(error);
      } else {
        this.error.set(errorMessage(error));
      }
    } finally {
      this.busy.set(false);
    }
  }
}
