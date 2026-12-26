import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  input,
  linkedSignal,
  OnDestroy,
  signal,
  viewChild,
} from '@angular/core';
import type { MessageKey } from '@signatrak/shared/i18n';
import {
  LIMITS,
  validateSignatureImage,
  type SignatureFont,
  type SignatureKind,
  type SignatureMethod,
} from '@signatrak/shared/domain';
import { ButtonDirective } from '../button/button';
import { TranslatePipe } from '../i18n/t.pipe';
import { InputDirective } from '../input/input';
import {
  bytesToBase64,
  canvasPng,
  inkColour,
  loadSignatureFonts,
  SIGNATURE_FONT_FAMILIES,
  SIGNATURE_FONTS,
  typedSignaturePng,
} from './signature-image';

/** What the pad produced; `image` is base64 without the data: prefix. */
export interface SignatureDraft {
  method: SignatureMethod;
  image: string;
  font?: SignatureFont;
  typedText?: string;
}

/** The pad's messages that address the reader: usted for signers, tú for members (XR-01). */
export interface SignaturePadTexts {
  typeName: MessageKey;
  typeInitials: MessageKey;
  drawHint: MessageKey;
  drawEmpty: MessageKey;
  typeEmpty: MessageKey;
  uploadEmpty: MessageKey;
  wrongType: MessageKey;
}

const METHODS: {
  value: SignatureMethod;
  label: 'sign.adopt.type' | 'sign.adopt.draw' | 'sign.adopt.upload';
}[] = [
  { value: 'type', label: 'sign.adopt.type' },
  { value: 'draw', label: 'sign.adopt.draw' },
  { value: 'upload', label: 'sign.adopt.upload' },
];

/**
 * The signature pad (FR-04-030, FR-04-031, FR-01-051): draw, type in one of
 * three handwriting fonts, or upload a PNG/JPG. Typing comes first: it is the
 * keyboard and screen-reader path (FR-04-051). Render it when it is needed; a
 * new instance starts empty. The parent reads the result with `capture()`.
 */
@Component({
  selector: 'st-signature-pad',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ButtonDirective, InputDirective, TranslatePipe],
  host: { class: 'flex flex-col gap-4' },
  template: `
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
              {{ (kind() === 'initials' ? texts().typeInitials : texts().typeName) | t }}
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
            {{ texts().drawHint | t }}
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

    @if (error(); as key) {
      <p class="text-body-sm text-danger" role="alert">{{ key | t }}</p>
    }
  `,
})
export class SignaturePad implements OnDestroy {
  readonly kind = input.required<SignatureKind>();
  /** The name, or the initials, the typed signature starts with (FR-04-031). */
  readonly defaultText = input.required<string>();
  readonly texts = input.required<SignaturePadTexts>();

  private readonly pad = viewChild<ElementRef<HTMLCanvasElement>>('pad');

  protected readonly methods = METHODS;
  protected readonly fonts = SIGNATURE_FONTS;
  protected readonly method = signal<SignatureMethod>('type');
  protected readonly typed = linkedSignal(() => this.defaultText());
  protected readonly font = signal<SignatureFont>('dancing-script');
  protected readonly strokes = signal(0);
  protected readonly upload = signal<Uint8Array | null>(null);
  protected readonly uploadPreview = signal<string | null>(null);
  protected readonly error = signal<MessageKey | null>(null);
  private drawing = false;

  constructor() {
    void loadSignatureFonts();
  }

  ngOnDestroy(): void {
    this.setUpload(null);
  }

  /** The signature as it stands, or null after showing what is missing. */
  async capture(): Promise<SignatureDraft | null> {
    this.error.set(null);
    switch (this.method()) {
      case 'type': {
        const typedText = this.typed().trim();
        if (!typedText) return this.missing(this.texts().typeEmpty);
        await loadSignatureFonts();
        const font = this.font();
        const image = typedSignaturePng(typedText, font);
        return image
          ? { method: 'type', image, font, typedText }
          : this.missing('sign.adopt.failed');
      }
      case 'draw': {
        const canvas = this.pad()?.nativeElement;
        const image = this.strokes() > 0 && canvas ? canvasPng(canvas) : null;
        return image ? { method: 'draw', image } : this.missing(this.texts().drawEmpty);
      }
      case 'upload': {
        const bytes = this.upload();
        return bytes
          ? { method: 'upload', image: bytesToBase64(bytes) }
          : this.missing(this.texts().uploadEmpty);
      }
    }
  }

  private missing(key: MessageKey): null {
    this.error.set(key);
    return null;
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
      this.error.set('sign.adopt.tooLarge');
      return;
    }
    const bytes = new Uint8Array(await file.arrayBuffer());
    if (validateSignatureImage(bytes)) {
      this.setUpload(null);
      this.error.set(this.texts().wrongType);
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
}
