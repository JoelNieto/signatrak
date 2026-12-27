import {
  afterNextRender,
  ChangeDetectionStrategy,
  Component,
  computed,
  DestroyRef,
  effect,
  ElementRef,
  inject,
  Injector,
  input,
  linkedSignal,
  OnInit,
  output,
  signal,
  untracked,
  viewChild,
} from '@angular/core';
import { describeError } from '@signatrak/web/data-access';
import {
  ButtonDirective,
  FieldText,
  IconComponent,
  type IconName,
  InputDirective,
  signerTone,
  TranslatePipe,
} from '@signatrak/web/ui';
import {
  FIELD_TYPES,
  fieldColourCss,
  fieldStyling,
  formatSenderValue,
  LIMITS,
  normalizeFieldStyle,
  SENDER_FIELD_TYPES,
  SENDER_ONLY_FIELD_TYPES,
  type FieldStyle,
  type FieldType,
  type SenderFieldType,
} from '@signatrak/shared/domain';
import { translate, type MessageKey } from '@signatrak/shared/i18n';
import {
  clampToPage,
  copyStyleToDocument,
  copyToAllPages,
  diffFields,
  duplicateField,
  FieldHistory,
  isSenderField,
  NO_SENDER_SETTINGS,
  placeField,
  SENDER,
  fieldGap,
  SHARED_SENDER_PROPS,
  withSaved,
  type EditorField,
  type PageSize,
} from './field-editor-state';
import { checkSenderValue, pageList, SenderValueField, type SenderRules } from './sender-value';
import { FieldStylePanel } from './field-style-panel';
import { PageImage } from './page-image';
import { PageNavigator } from './page-navigator';
import { clampPageIndex, currentPageIndex, fitWidthZoom, flattenPages } from './page-navigation';
import type { WorkspaceDocument } from './workspace';
import { EditorBackend, type EditorModel } from './editor-backend';

const ZOOMS = [50, 75, 100, 125, 150] as const;
/** Page width in CSS pixels at 100% zoom. */
const BASE_PAGE_PX = 720;
const SAVE_DELAY_MS = 500;
const DRAG_TYPE = 'application/x-signatrak-field';
/** FR-03-020: what signers fill; Fecha and Número are the sender's only (FR-05-050). */
const SIGNER_FIELD_TYPES = FIELD_TYPES.filter((t) => !SENDER_ONLY_FIELD_TYPES.includes(t));

/** A sender field change: the settings every placement of its key shares (BR-05-10). */
type SharedChange = Partial<Pick<EditorField, (typeof SHARED_SENDER_PROPS)[number]>>;

/** Palette icons (FR-03-020). */
const TYPE_ICONS: Record<FieldType, IconName> = {
  signature: 'pen',
  initials: 'type',
  name: 'user',
  date_signed: 'calendar',
  text: 'textbox',
  checkbox: 'checkbox',
  // Sender fields (FR-05-050)
  date: 'calendar',
  number: 'type',
  dropdown: 'chevron-down',
};

interface Gesture {
  key: string;
  mode: 'move' | 'resize';
  startX: number;
  startY: number;
  origin: EditorField;
  /** CSS pixels per PDF point on the page being edited. */
  scale: number;
  page: PageSize;
}

/**
 * Paso 3 — Campos (FR-03-020..027). Positions are kept in PDF points and drawn
 * as percentages of the page, so a field stays put at any zoom or screen size
 * (FR-03-025, AC-03-15). Changes save on their own a moment after each action.
 */
@Component({
  selector: 'st-fields-step',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    FieldStylePanel,
    FieldText,
    ButtonDirective,
    IconComponent,
    InputDirective,
    TranslatePipe,
    PageImage,
    PageNavigator,
    SenderValueField,
  ],
  host: { '(window:keydown)': 'onKey($event)' },
  template: `
    <!-- FR-03-027: the editor needs a tablet or larger. -->
    <p class="rounded-md border border-line bg-surface-raised p-4 md:hidden" role="status">
      {{ 'editor.phoneOnly' | t }}
    </p>

    <!--
      Three panes, as in the design: signers and palette | pages | selected field.
      On tablets the selected-field pane moves under the palette so the page keeps its width.
    -->
    <div
      class="hidden overflow-hidden rounded-lg border border-line md:grid md:grid-cols-[16rem_minmax(0,1fr)] lg:grid-cols-[16rem_minmax(0,1fr)_19rem]"
    >
      <!--
        On desktop the side panes take the page column's height and scroll on their own,
        so a long list (e.g. many sender values to place again) doesn't stretch the editor.
      -->
      <aside
        class="flex flex-col gap-6 border-r border-line p-6 lg:h-0 lg:min-h-full lg:overflow-y-auto"
      >
        @if (signers().length === 0) {
          @if (canEditSigners()) {
            <p class="text-body-sm text-ink-muted">{{ 'fields.noSignersHere' | t }}</p>
            <button
              stButton
              variant="secondary"
              type="button"
              data-edit-signers
              (click)="openSigners()"
            >
              <st-icon name="users" />
              {{ addSignersLabel() | t }}
            </button>
          } @else {
            <p class="text-body-sm text-ink-muted">{{ 'fields.noSigners' | t }}</p>
          }
        } @else {
          <fieldset class="flex flex-col gap-2">
            <legend class="mb-2 flex w-full items-center justify-between gap-2 text-label">
              {{ 'fields.signerFor' | t }}
              <!-- The recipients can change here without going back to Destinatarios. -->
              @if (canEditSigners()) {
                <button
                  type="button"
                  class="-my-1 rounded-sm px-1 py-1 text-body-sm font-normal text-brand underline-offset-2 hover:underline focus-ring"
                  data-edit-signers
                  (click)="openSigners()"
                >
                  {{ 'fields.editSigners' | t }}
                </button>
              }
            </legend>
            @for (s of signers(); track s.id; let i = $index) {
              <label
                class="flex cursor-pointer items-center gap-3 rounded-md border px-3 py-2 text-body-sm focus-ring-within"
                [class]="
                  s.id === signerId()
                    ? tone(s.colour).border + ' ' + tone(s.colour).fill
                    : 'border-line-control'
                "
              >
                <input
                  type="radio"
                  name="signer"
                  class="sr-only"
                  [checked]="s.id === signerId()"
                  (change)="pickAssignee(s.id)"
                />
                <span
                  class="inline-flex size-6 shrink-0 items-center justify-center rounded-pill text-caption"
                  [class]="tone(s.colour).badge"
                  aria-hidden="true"
                  >{{ i + 1 }}</span
                >
                <span class="flex min-w-0 flex-col">
                  <span class="truncate font-medium text-ink">{{ s.name }}</span>
                  <span class="text-caption text-ink-muted">
                    {{ 'fields.signerNumber' | t: { n: i + 1 } }} · {{ countLabel(s.id) }}
                  </span>
                </span>
              </label>
            }
            <!-- FR-05-050: values the sender fills before sending. -->
            <label
              class="flex cursor-pointer items-center gap-3 rounded-md border px-3 py-2 text-body-sm focus-ring-within"
              [class]="
                senderSelected()
                  ? 'border-dashed border-ink-muted bg-surface-raised'
                  : 'border-line-control'
              "
              data-assignee-sender
            >
              <input
                type="radio"
                name="signer"
                class="sr-only"
                [checked]="senderSelected()"
                (change)="pickAssignee(sender)"
              />
              <span
                class="inline-flex size-6 shrink-0 items-center justify-center rounded-pill bg-surface-sunken text-ink-muted"
                aria-hidden="true"
              >
                <st-icon name="user" [size]="14" />
              </span>
              <span class="flex min-w-0 flex-col">
                <span class="truncate font-medium text-ink">{{
                  'templates.senderFields.assignee' | t
                }}</span>
                <span class="text-caption text-ink-muted">{{ countLabel(sender) }}</span>
              </span>
            </label>
          </fieldset>

          <div class="flex flex-col gap-2">
            <h2 class="text-label">
              {{ (senderSelected() ? 'fields.sender.palette' : 'fields.palette') | t }}
            </h2>
            <div class="grid grid-cols-2 gap-2">
              @for (type of paletteTypes(); track type) {
                <button
                  type="button"
                  draggable="true"
                  class="flex h-11 items-center gap-2 rounded-sm border px-2 text-left text-body-sm focus-ring"
                  [class]="
                    tool() === type && !reuseKey()
                      ? 'border-brand bg-brand-subtle text-brand'
                      : 'border-line-control bg-surface text-ink hover:bg-surface-raised'
                  "
                  [attr.aria-pressed]="tool() === type && !reuseKey()"
                  (click)="pickTool(type)"
                  (dragstart)="onPaletteDrag($event, type)"
                >
                  <st-icon [name]="typeIcons[type]" />
                  <span class="min-w-0 leading-tight">{{ typeLabel(type) }}</span>
                </button>
              }
            </div>
            <p class="text-caption text-ink-muted">{{ 'fields.placeHint' | t }}</p>
          </div>

          <!-- FR-05-052: the same value placed again, e.g. on another page. -->
          @if (senderSelected() && savedKeys().length > 0) {
            <div class="flex flex-col gap-2" data-sender-again>
              <h2 class="text-label">{{ 'fields.sender.again' | t }}</h2>
              <div class="flex flex-col gap-1">
                @for (k of savedKeys(); track k.senderKey) {
                  <button
                    type="button"
                    class="flex h-9 items-center gap-2 rounded-sm border px-2 text-left text-body-sm focus-ring"
                    [class]="
                      reuseKey() === k.senderKey
                        ? 'border-brand bg-brand-subtle text-brand'
                        : 'border-line-control bg-surface text-ink hover:bg-surface-raised'
                    "
                    [attr.aria-pressed]="reuseKey() === k.senderKey"
                    (click)="pickReuse(k)"
                  >
                    <st-icon [name]="typeIcons[k.type]" [size]="16" />
                    <span class="min-w-0 truncate">{{ k.label }}</span>
                  </button>
                }
              </div>
              <p class="text-caption text-ink-muted">{{ 'fields.sender.againHint' | t }}</p>
            </div>
          }
        }
      </aside>

      <div class="flex min-w-0 flex-col bg-surface-sunken md:row-span-2 lg:row-span-1">
        <div
          class="flex flex-wrap items-center justify-between gap-3 border-b border-line bg-surface px-4 py-2"
        >
          <div class="flex items-center gap-1">
            <button
              stButton
              variant="quiet"
              size="sm"
              type="button"
              [disabled]="!canUndo()"
              (click)="undo()"
            >
              <st-icon name="undo" [size]="16" />
              {{ 'action.undo' | t }}
            </button>
            <button
              stButton
              variant="quiet"
              size="sm"
              type="button"
              [disabled]="!canRedo()"
              (click)="redo()"
            >
              <st-icon name="redo" [size]="16" />
              {{ 'action.redo' | t }}
            </button>
          </div>
          @if (canPreview()) {
            <button
              stButton
              variant="quiet"
              size="sm"
              type="button"
              [title]="'preview.title' | t"
              [disabled]="signers().length === 0"
              (click)="openPreview()"
              data-open-preview
            >
              <st-icon name="eye" [size]="16" />
              <span class="sr-only xl:not-sr-only">{{ 'preview.open' | t }}</span>
            </button>
          }
          @if (pages().length > 0) {
            <!-- FR-03-028: the document as it will print, to check each field's alignment. -->
            <button
              stButton
              variant="quiet"
              size="sm"
              type="button"
              [title]="'editor.flatPreview' | t"
              (click)="openFlatPreview()"
              data-flat-preview
            >
              <st-icon name="file" [size]="16" />
              <span class="sr-only xl:not-sr-only">{{ 'editor.flatPreview' | t }}</span>
            </button>
          }
          <!-- Where am I: the document and the page, with ‹ › across documents. -->
          @if (pages().length > 0) {
            <div class="flex items-center gap-1 text-body-sm" data-page-nav>
              <button
                stButton
                variant="quiet"
                size="sm"
                type="button"
                [class]="railOpen() ? 'text-brand' : ''"
                [attr.aria-pressed]="railOpen()"
                [title]="'fields.pages' | t"
                data-rail-toggle
                (click)="railOpen.set(!railOpen())"
              >
                <st-icon name="panel" [size]="16" />
                <span class="sr-only">{{ 'fields.pages' | t }}</span>
              </button>
              @if (envelope().documents.length > 1) {
                <select
                  class="h-9 max-w-44 truncate rounded-sm border border-line-control bg-surface px-2 text-ink"
                  [attr.aria-label]="'fields.document' | t"
                  (change)="goToDocument($any($event.target).value)"
                  data-document-select
                >
                  @for (d of envelope().documents; track d.id) {
                    <option [value]="d.id" [selected]="d.id === currentPage()?.documentId">
                      {{ d.name }}
                    </option>
                  }
                </select>
              }
              <button
                type="button"
                class="grid size-9 place-items-center rounded-sm text-ink-muted hover:bg-surface-sunken hover:text-ink focus-ring disabled:opacity-40"
                [attr.aria-label]="'fields.prevPage' | t"
                [disabled]="currentIndex() === 0"
                (click)="goToPage(currentIndex() - 1)"
                data-prev-page
              >
                ‹
              </button>
              <label class="flex items-center gap-1 text-ink-muted">
                <span class="sr-only">{{ 'fields.currentPage' | t }}</span>
                {{ 'fields.pageWord' | t }}
                <input
                  class="h-9 w-12 rounded-sm border border-line-control bg-surface px-1 text-center text-ink tabular-nums focus-ring"
                  type="number"
                  min="1"
                  [max]="currentPage()?.pageCount ?? 1"
                  [value]="currentPage()?.page ?? 1"
                  (change)="goToPageInDocument(+$any($event.target).value)"
                  data-page-input
                />
                {{ 'fields.ofTotal' | t: { total: currentPage()?.pageCount ?? 0 } }}
              </label>
              <button
                type="button"
                class="grid size-9 place-items-center rounded-sm text-ink-muted hover:bg-surface-sunken hover:text-ink focus-ring disabled:opacity-40"
                [attr.aria-label]="'fields.nextPage' | t"
                [disabled]="currentIndex() >= pages().length - 1"
                (click)="goToPage(currentIndex() + 1)"
                data-next-page
              >
                ›
              </button>
            </div>
          }
          <p
            class="flex items-center gap-1 text-body-sm"
            [class]="saveError() ? 'text-danger' : 'text-ink-muted'"
            aria-live="polite"
          >
            @if (!saveError() && !saving() && !dirty()) {
              <st-icon name="check" [size]="16" />
            }
            {{ saveStatus() }}
          </p>
          <label class="flex items-center gap-2 text-body-sm text-ink-muted">
            <span class="sr-only">{{ 'fields.zoom' | t }}</span>
            <select
              class="h-9 rounded-sm border border-line-control bg-surface px-2 text-ink"
              (change)="setZoom($any($event.target).value)"
            >
              <option value="fit" [selected]="zoomMode() === 'fit'">
                {{ 'fields.zoomFit' | t }}
              </option>
              @for (z of zooms; track z) {
                <!-- [selected] per option: [value] on the select runs before @for renders. -->
                <option [value]="z" [selected]="z === zoomMode()">{{ z }}%</option>
              }
            </select>
          </label>
        </div>

        <div class="flex min-h-0">
          @if (railOpen() && pages().length > 0) {
            <st-page-navigator
              class="max-h-[calc(100dvh-10rem)] w-36 shrink-0 overflow-y-auto border-r border-line bg-surface"
              [pages]="pages()"
              [fields]="fields()"
              [colours]="colours()"
              [current]="currentIndex()"
              (pick)="goToPage($event)"
            />
          }
          <!-- The pages scroll inside the workspace, so the palette and the selected field stay in view. -->
          <div
            #scroller
            class="relative flex max-h-[calc(100dvh-10rem)] min-h-[32rem] min-w-0 flex-1 flex-col items-center gap-8 overflow-auto p-6"
            (scroll)="onScroll()"
          >
            @for (doc of envelope().documents; track doc.id) {
              <section class="flex flex-col items-center gap-4">
                <h2 class="self-start text-label text-ink-muted">{{ doc.name }}</h2>
                @for (page of doc.pages ?? []; track $index; let n = $index) {
                  <div
                    data-page
                    role="group"
                    class="@container relative border border-line bg-surface"
                    [class.cursor-crosshair]="!!tool()"
                    [style.width.px]="pageWidthPx(page)"
                    [style.aspect-ratio]="page.width + ' / ' + page.height"
                    [attr.aria-label]="'fields.page' | t: { n: n + 1, total: doc.pageCount ?? 0 }"
                    [attr.tabindex]="tool() ? 0 : null"
                    (click)="onPageClick($event, doc, n + 1)"
                    (keydown.enter)="onPageEnter($event, doc, n + 1)"
                    (dragover)="$event.preventDefault()"
                    (drop)="onDrop($event, doc, n + 1)"
                  >
                    <st-page-image [documentId]="doc.id" [page]="n + 1" />
                    @for (f of fieldsOn(doc.id, n + 1); track f.key) {
                      <button
                        type="button"
                        class="absolute flex items-start justify-between gap-1 overflow-hidden rounded-sm border-2 px-1 text-left text-caption focus-ring"
                        [class]="fieldClasses(f)"
                        [style.left.%]="(f.x / page.width) * 100"
                        [style.top.%]="(f.y / page.height) * 100"
                        [style.width.%]="(f.width / page.width) * 100"
                        [style.height.%]="(f.height / page.height) * 100"
                        [attr.aria-label]="fieldLabel(f)"
                        [attr.aria-pressed]="selectedKey() === f.key"
                        (click)="$event.stopPropagation(); selectedKey.set(f.key)"
                        (pointerdown)="startGesture($event, f, 'move', page)"
                      >
                        @if (printed(f); as text) {
                          <!-- FR-09-007: as it will print; the signer is the number, the colour and the name read aloud. -->
                          <st-field-text
                            [text]="text"
                            [fieldStyle]="f.style"
                            [width]="f.width"
                            [height]="f.height"
                            [pageWidth]="page.width"
                            [multiline]="f.multiline"
                            data-field-text
                          />
                        } @else if (f.type === 'checkbox' && f.style) {
                          <span
                            class="absolute inset-0 grid place-items-center"
                            [style.color]="css(f.style.colour)"
                            aria-hidden="true"
                            >✓</span
                          >
                        } @else {
                          <!-- Label (or type) and signer, so a field reads without its colour (FR-03-021). -->
                          <span class="flex min-w-0 flex-col leading-tight">
                            <span class="truncate font-medium"
                              >{{ f.label || typeLabel(f.type) }}{{ f.required ? '' : ' ?' }}</span
                            >
                            <span class="truncate">{{ fieldSubtitle(f) }}</span>
                          </span>
                        }
                        @if (!isSender(f)) {
                          <span
                            class="relative inline-flex size-4 shrink-0 items-center justify-center rounded-pill text-[10px]"
                            [class]="tone(colourOf(f.recipientId)).badge"
                            [class.ml-auto]="f.style?.align !== 'right'"
                            aria-hidden="true"
                            >{{ signerNumber(f.recipientId) }}</span
                          >
                        }
                        @if (selectedKey() === f.key) {
                          <span
                            class="absolute right-0 bottom-0 size-3 cursor-se-resize bg-ink"
                            aria-hidden="true"
                            (pointerdown)="
                              $event.stopPropagation(); startGesture($event, f, 'resize', page)
                            "
                          ></span>
                        }
                      </button>
                    }
                  </div>
                }
              </section>
            }
          </div>
        </div>
      </div>

      <aside
        class="flex flex-col gap-5 border-t border-r border-line p-6 md:col-start-1 md:row-start-2 lg:col-start-3 lg:row-start-1 lg:h-0 lg:min-h-full lg:overflow-y-auto lg:border-t-0 lg:border-r-0 lg:border-l"
        [attr.aria-label]="'fields.selected' | t"
      >
        @if (selected(); as f) {
          @if (isSender(f)) {
            <div class="flex flex-col gap-1">
              <h2 class="text-heading-md">{{ 'fields.sender.selected' | t }}</h2>
              <p class="text-body-sm text-ink-muted">
                {{ typeLabel(f.type) }} · {{ 'templates.senderFields.assignee' | t }}
              </p>
            </div>
            <div class="flex flex-col gap-1">
              <label class="flex flex-col gap-1 text-label">
                {{ 'fields.sender.label' | t }}
                <input
                  stInput
                  data-sender-label
                  required
                  [attr.maxlength]="maxSenderLabel"
                  [attr.aria-invalid]="!f.label?.trim()"
                  [value]="f.label ?? ''"
                  (change)="updateSender(f, { label: $any($event.target).value.trim() })"
                />
              </label>
              <!-- FR-05-052: the key API clients send; it stays when the name changes. -->
              <p class="text-caption text-ink-muted" data-sender-key>
                @if (f.senderKey) {
                  {{ 'templates.senderFields.key' | t: { clave: f.senderKey } }}
                } @else {
                  {{ 'fields.sender.notYetKey' | t }}
                }
              </p>
            </div>
            @if (sameKeyText(f); as text) {
              <p class="rounded-sm bg-info-subtle px-3 py-2 text-body-sm text-ink" data-same-key>
                {{ text }}
              </p>
            }
            <label class="flex items-center gap-2 text-body-sm">
              <input
                type="checkbox"
                class="size-5 accent-brand"
                [checked]="f.required"
                (change)="updateSender(f, { required: $any($event.target).checked })"
              />
              {{ 'fields.required' | t }}
            </label>
            @switch (f.type) {
              @case ('text') {
                <label class="flex flex-col gap-1 text-label">
                  {{ 'fields.maxLength' | t }}
                  <input
                    stInput
                    type="number"
                    min="1"
                    [max]="maxSenderText"
                    [value]="f.maxLength ?? ''"
                    (change)="updateSender(f, { maxLength: numberOrNull($event) })"
                  />
                </label>
                <label class="flex items-center gap-2 text-body-sm">
                  <input
                    type="checkbox"
                    class="size-5 accent-brand"
                    [checked]="f.multiline"
                    (change)="updateSender(f, { multiline: $any($event.target).checked })"
                  />
                  {{ 'fields.sender.multiline' | t }}
                </label>
              }
              @case ('number') {
                <div class="grid grid-cols-3 gap-2">
                  <label class="flex flex-col gap-1 text-label">
                    {{ 'fields.sender.min' | t }}
                    <input
                      stInput
                      inputmode="decimal"
                      [value]="f.minValue ?? ''"
                      (change)="updateSender(f, { minValue: numberOrNull($event) })"
                    />
                  </label>
                  <label class="flex flex-col gap-1 text-label">
                    {{ 'fields.sender.max' | t }}
                    <input
                      stInput
                      inputmode="decimal"
                      [value]="f.maxValue ?? ''"
                      (change)="updateSender(f, { maxValue: numberOrNull($event) })"
                    />
                  </label>
                  <label class="flex flex-col gap-1 text-label">
                    {{ 'fields.sender.decimals' | t }}
                    <input
                      stInput
                      type="number"
                      min="0"
                      [max]="maxDecimals"
                      [value]="f.decimals ?? 0"
                      (change)="updateSender(f, { decimals: numberOrNull($event) })"
                    />
                  </label>
                </div>
              }
              @case ('dropdown') {
                <label class="flex flex-col gap-1 text-label">
                  {{ 'fields.sender.options' | t: { min: minOptions, max: maxOptions } }}
                  <textarea
                    stInput
                    rows="4"
                    [attr.aria-invalid]="(f.options?.length ?? 0) < minOptions"
                    [value]="
                      (f.options ?? []).join(
                        '
'
                      )
                    "
                    (change)="updateSender(f, { options: optionsOf($event) })"
                  ></textarea>
                </label>
              }
            }
            @if (f.type === 'text') {
              <label class="flex flex-col gap-1 text-label">
                {{ 'fields.placeholder' | t }}
                <input
                  stInput
                  maxlength="100"
                  [value]="f.placeholder ?? ''"
                  (change)="updateSender(f, { placeholder: $any($event.target).value || null })"
                />
              </label>
            }
            @if (selectedRules(); as rules) {
              @if (holdsValues) {
                <!-- FR-05-054: on a draft, this is the envelope's value, the same one Revisar y enviar shows. -->
                @if (f.senderKey) {
                  <st-sender-value
                    [rules]="rules"
                    [value]="valueOf(f.senderKey)"
                    [label]="'fields.sender.value' | t"
                    [inputId]="'valor-' + f.key"
                    (committed)="setValue(f.senderKey, $event)"
                  />
                  @if (valueError()) {
                    <p class="text-body-sm text-danger" role="alert">{{ valueError() }}</p>
                  }
                }
              } @else {
                <!-- A default is optional whether or not the value is required. -->
                <st-sender-value
                  [rules]="optional(rules)"
                  [value]="f.defaultValue"
                  [label]="'fields.sender.default' | t"
                  [inputId]="'predeterminado-' + f.key"
                  (committed)="updateSender(f, { defaultValue: $event })"
                />
              }
            }
            <st-field-style-panel
              [type]="f.type"
              [fieldStyle]="f.style"
              [canApplyToAll]="otherStyled(f)"
              [note]="styleNote()"
              (styleChange)="updateStyle(f.key, $event)"
              (applyToAll)="applyStyleToAll(f)"
            />
            <p class="rounded-sm bg-surface-raised px-3 py-2 text-code text-ink-muted">
              {{
                'fields.position'
                  | t: { page: f.page, width: round(f.width), height: round(f.height) }
              }}
            </p>
            <div class="flex flex-wrap gap-2">
              <button stButton variant="secondary" size="sm" type="button" (click)="duplicate(f)">
                {{ 'action.duplicateField' | t }}
              </button>
            </div>
            <div class="mt-auto">
              <button stButton variant="danger" size="sm" type="button" (click)="remove(f.key)">
                <st-icon name="x" [size]="16" />
                {{ 'action.deleteField' | t }}
              </button>
            </div>
          } @else {
            <div class="flex flex-col gap-1">
              <h2 class="text-heading-md">{{ 'fields.selected' | t }}</h2>
              <p class="text-body-sm text-ink-muted">
                {{ typeLabel(f.type) }} · {{ signerName(f.recipientId) }}
              </p>
            </div>
            <!-- The design's panel: reassign the field and name it for the signer. -->
            <label class="flex flex-col gap-1 text-label">
              {{ 'fields.assignedTo' | t }}
              <select stInput (change)="update(f.key, { recipientId: $any($event.target).value })">
                @for (s of signers(); track s.id; let i = $index) {
                  <option [value]="s.id" [selected]="s.id === f.recipientId">
                    {{ i + 1 }} · {{ s.name }}
                  </option>
                }
              </select>
            </label>
            <label class="flex flex-col gap-1 text-label">
              {{ 'fields.label' | t }}
              <input
                stInput
                [attr.maxlength]="maxLabel"
                [required]="f.type === 'text' || f.type === 'dropdown'"
                [value]="f.label ?? ''"
                (change)="update(f.key, { label: $any($event.target).value || null })"
              />
            </label>
            @if (f.type === 'name' || f.type === 'date_signed') {
              <p class="text-body-sm text-ink-muted">{{ 'fields.autoFilled' | t }}</p>
            } @else {
              <label class="flex items-center gap-2 text-body-sm">
                <input
                  type="checkbox"
                  class="size-5 accent-brand"
                  [checked]="f.required"
                  (change)="update(f.key, { required: $any($event.target).checked })"
                />
                {{ 'fields.required' | t }}
              </label>
            }
            @if (f.type === 'dropdown') {
              <!-- FR-03-023: what the signer picks from. -->
              <label class="flex flex-col gap-1 text-label">
                {{ 'fields.sender.options' | t: { min: minOptions, max: maxOptions } }}
                <textarea
                  stInput
                  rows="4"
                  data-signer-options
                  [attr.aria-invalid]="(f.options?.length ?? 0) < minOptions"
                  [value]="
                    (f.options ?? []).join(
                      '
'
                    )
                  "
                  (change)="update(f.key, { options: optionsOf($event) })"
                ></textarea>
              </label>
            }
            @if (f.type === 'text') {
              <label class="flex flex-col gap-1 text-label">
                {{ 'fields.placeholder' | t }}
                <input
                  stInput
                  maxlength="100"
                  [value]="f.placeholder ?? ''"
                  (change)="update(f.key, { placeholder: $any($event.target).value || null })"
                />
              </label>
              <label class="flex flex-col gap-1 text-label">
                {{ 'fields.maxLength' | t }}
                <input
                  stInput
                  type="number"
                  min="1"
                  max="500"
                  [value]="f.maxLength ?? ''"
                  (change)="update(f.key, { maxLength: +$any($event.target).value || null })"
                />
              </label>
            }
            <st-field-style-panel
              [type]="f.type"
              [fieldStyle]="f.style"
              [canApplyToAll]="otherStyled(f)"
              [note]="styleNote()"
              (styleChange)="updateStyle(f.key, $event)"
              (applyToAll)="applyStyleToAll(f)"
            />
            <p class="rounded-sm bg-surface-raised px-3 py-2 text-code text-ink-muted">
              {{
                'fields.position'
                  | t: { page: f.page, width: round(f.width), height: round(f.height) }
              }}
            </p>
            <div class="flex flex-wrap gap-2">
              <button stButton variant="secondary" size="sm" type="button" (click)="duplicate(f)">
                {{ 'action.duplicateField' | t }}
              </button>
              @if (f.type === 'initials') {
                <button
                  stButton
                  variant="secondary"
                  size="sm"
                  type="button"
                  (click)="addToAllPages(f)"
                >
                  {{ 'action.addToAllPages' | t }}
                </button>
              }
            </div>
            <div class="mt-auto">
              <button stButton variant="danger" size="sm" type="button" (click)="remove(f.key)">
                <st-icon name="x" [size]="16" />
                {{ 'action.deleteField' | t }}
              </button>
            </div>
          }
        } @else {
          <h2 class="text-heading-md">{{ 'fields.selected' | t }}</h2>
          <p class="text-body-sm text-ink-muted">{{ 'fields.noneSelected' | t }}</p>
        }
      </aside>
    </div>
  `,
})
export class FieldsStep implements OnInit {
  readonly envelope = input.required<EditorModel>();
  /**
   * Where to open, from a link elsewhere (Revisar y enviar): a document's page,
   * or the envelope's last page, where a missing Firma usually goes.
   */
  readonly openAt = input<{ documentId: string; page: number } | 'last' | null>(null);
  /** The signer selected on opening, so new fields are theirs (a missing Firma, FR-03-040). */
  readonly openFor = input<string | null>(null);
  /** Offers "Vista previa": the pages as the selected signer will see them. */
  readonly canPreview = input(false);
  /** The selected signer and the fields as they stand now, unsaved ones included. */
  readonly preview = output<{ signerId: string | null; fields: readonly EditorField[] }>();
  /** What "saved" reads as: a draft, or a template. */
  readonly savedLabel = input<MessageKey>('draft.saved');
  /** The envelope editor lets the sender change recipients from here; templates edit roles elsewhere. */
  readonly canEditSigners = input(false);
  /** The empty state's button: recipients for an envelope, roles for a template. */
  readonly addSignersLabel = input<MessageKey>('fields.addSigners');
  /** Asks the page to open the recipients editor, once pending field changes are saved. */
  readonly editSigners = output<void>();

  protected readonly typeIcons = TYPE_ICONS;
  protected readonly maxLabel = LIMITS.maxFieldLabelLength;
  protected readonly sender = SENDER;
  protected readonly maxSenderLabel = LIMITS.maxSenderFieldLabelLength;
  protected readonly maxSenderText = LIMITS.maxSenderTextLength;
  protected readonly maxDecimals = LIMITS.maxSenderNumberDecimals;
  protected readonly minOptions = LIMITS.minDropdownOptions;
  protected readonly maxOptions = LIMITS.maxDropdownOptions;
  protected readonly zooms = ZOOMS;
  /** A percentage, or "Ajustar al ancho" (the zoom then follows the space the pages have). */
  protected readonly zoomMode = signal<number | 'fit'>(100);
  private readonly scrollerWidth = signal(0);
  protected readonly zoom = computed(() => {
    const mode = this.zoomMode();
    // p-6 on each side of the pages.
    return mode === 'fit' ? fitWidthZoom(this.scrollerWidth() - 48, BASE_PAGE_PX) : mode;
  });
  /** The thumbnail rail: open from the laptop width, where the editor has room for it. */
  protected readonly railOpen = signal(
    typeof window === 'undefined' || window.matchMedia?.('(min-width: 1280px)').matches !== false,
  );
  protected readonly pages = computed(() => flattenPages(this.envelope().documents));
  protected readonly currentIndex = signal(0);
  protected readonly currentPage = computed(() => this.pages()[this.currentIndex()] ?? null);
  protected readonly colours = computed(
    () => new Map(this.envelope().recipients.map((r) => [r.id, r.colour] as const)),
  );
  private readonly scroller = viewChild<ElementRef<HTMLElement>>('scroller');
  private scrollFrame = 0;
  private readonly injector = inject(Injector);
  protected readonly tool = signal<FieldType | null>(null);
  /** FR-05-052: placing an existing sender value again, rather than a new one. */
  protected readonly reuseKey = signal<string | null>(null);
  /** The selected assignee: a signer (or role), or `SENDER`. */
  protected readonly signerId = signal<string | null>(null);
  protected readonly selectedKey = signal<string | null>(null);
  protected readonly fields = signal<EditorField[]>([]);
  protected readonly canUndo = signal(false);
  protected readonly canRedo = signal(false);
  protected readonly saving = signal(false);
  protected readonly saveError = signal<string | null>(null);
  protected readonly dirty = signal(false);
  protected readonly valueError = signal<string | null>(null);
  /** What "Aplicar a todos" did, until the next change or selection. */
  protected readonly styleNote = linkedSignal({ source: this.selectedKey, computation: () => '' });

  private readonly commands = inject(EditorBackend);
  /** An envelope holds the sender's values; a template only their defaults. */
  protected readonly holdsValues = this.commands.holdsSenderValues;
  private history = new FieldHistory([]);
  private saved: EditorField[] = [];
  private saveTimer: ReturnType<typeof setTimeout> | undefined;
  private saveChain: Promise<void> = Promise.resolve();
  private gesture: Gesture | null = null;
  /** Bumped on every change, so a save knows whether newer edits are waiting. */
  private version = 0;

  protected readonly signers = computed(() =>
    this.envelope()
      .recipients.filter((r) => r.type === 'signer')
      .sort((a, b) => a.routingOrder - b.routingOrder),
  );
  protected readonly selected = computed(
    () => this.fields().find((f) => f.key === this.selectedKey()) ?? null,
  );
  protected readonly senderSelected = computed(() => this.signerId() === SENDER);
  protected readonly paletteTypes = computed<readonly FieldType[]>(() =>
    this.senderSelected() ? SENDER_FIELD_TYPES : SIGNER_FIELD_TYPES,
  );
  /** The saved sender values, one per key, to place again (FR-05-052). */
  protected readonly savedKeys = computed(() => {
    const byKey = new Map<string, EditorField>();
    for (const f of this.fields()) {
      if (isSenderField(f) && f.senderKey && !byKey.has(f.senderKey)) byKey.set(f.senderKey, f);
    }
    return [...byKey.values()];
  });
  protected readonly selectedRules = computed<SenderRules | null>(() => {
    const f = this.selected();
    return f && isSenderField(f) ? rulesOf(f) : null;
  });
  /** A sender field that cannot be saved yet, and why (FR-05-051). */
  private readonly heldBack = computed(() => {
    for (const f of this.fields()) {
      const gap = fieldGap(f);
      if (gap) return gap;
    }
    return null;
  });
  protected readonly saveStatus = computed(() => {
    if (this.saveError()) return this.saveError();
    const held = this.heldBack();
    if (held === 'unnamed') return translate('fields.sender.unnamed');
    if (held === 'needsOptions') {
      return translate('fields.sender.needsOptions', { min: LIMITS.minDropdownOptions });
    }
    if (this.saving() || this.dirty()) return translate('editor.saving');
    return translate(this.savedLabel());
  });

  constructor() {
    // The signers can change under the editor (added, removed, made Copia): keep the selection
    // valid and drop fields the server deleted with their signer (FR-03-015).
    effect(() => {
      const ids = new Set(this.signers().map((s) => s.id));
      untracked(() => this.syncSigners(ids));
    });
    // "Ajustar al ancho" follows the space the pages have.
    let resize: ResizeObserver | undefined;
    effect(() => {
      const el = this.scroller()?.nativeElement;
      resize?.disconnect();
      if (!el || typeof ResizeObserver === 'undefined') return;
      resize = new ResizeObserver(([entry]) =>
        this.scrollerWidth.set(entry.contentRect.width + 48),
      );
      resize.observe(el);
    });
    inject(DestroyRef).onDestroy(() => {
      resize?.disconnect();
      cancelAnimationFrame(this.scrollFrame);
    });
    const onMove = (e: PointerEvent) => this.onGestureMove(e);
    const onUp = () => this.endGesture();
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    inject(DestroyRef).onDestroy(() => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      // Leaving the step: save what is pending right away.
      if (this.saveTimer) {
        clearTimeout(this.saveTimer);
        void this.save();
      }
    });
  }

  ngOnInit(): void {
    // The editor owns the fields while open; later refetches do not overwrite them.
    const initial = [
      ...this.envelope().fields.map((f): EditorField => ({
        ...f,
        ...NO_SENDER_SETTINGS,
        // FR-03-023: a signer Lista keeps its options.
        options: f.options ?? null,
        key: f.id,
        id: f.id,
      })),
      // FR-05-050: sender fields sit beside the signers' under the "Remitente" assignee.
      ...(this.envelope().senderFields ?? []).map(
        ({ key: senderKey, value: _value, ...f }): EditorField => ({
          ...f,
          key: f.id,
          id: f.id,
          recipientId: SENDER,
          senderKey,
        }),
      ),
    ];
    this.history = new FieldHistory(initial);
    this.saved = initial;
    this.fields.set(initial);
    const openFor = this.openFor();
    this.signerId.set(
      this.signers().find((s) => s.id === openFor)?.id ?? this.signers()[0]?.id ?? null,
    );
    const at = this.openAt();
    if (at) {
      const pages = this.pages();
      const target =
        at === 'last'
          ? pages.length - 1
          : pages.findIndex((p) => p.documentId === at.documentId && p.page === at.page);
      if (target >= 0) {
        afterNextRender(() => this.goToPage(target, true), { injector: this.injector });
      }
    }
  }

  protected openPreview(): void {
    this.preview.emit({ signerId: this.signerId(), fields: this.fields() });
  }

  /**
   * FR-03-028: the current document as sealing will print it, in a new tab.
   * The tab opens inside the click (so it is not blocked) and gets the PDF once
   * pending changes are saved, since the server prints what is saved.
   */
  protected async openFlatPreview(): Promise<void> {
    const documentId = this.currentPage()?.documentId ?? this.envelope().documents[0]?.id;
    if (!documentId) return;
    const tab = window.open('', '_blank');
    if (tab) tab.opener = null;
    if (this.saveTimer) {
      clearTimeout(this.saveTimer);
      this.saveTimer = undefined;
    }
    await this.save();
    const url = this.commands.previewPdfUrl(this.envelope().id, documentId);
    if (tab) tab.location.href = url;
    else window.open(url, '_blank', 'noopener');
  }

  /** Saves what is pending first, so no field is saved for a signer the sender then removes. */
  protected async openSigners(): Promise<void> {
    if (this.saveTimer) {
      clearTimeout(this.saveTimer);
      this.saveTimer = undefined;
    }
    await this.save();
    this.editSigners.emit();
  }

  /* ───────────── page navigation ───────────── */

  protected setZoom(value: string): void {
    this.zoomMode.set(value === 'fit' ? 'fit' : +value);
  }

  /** The current page follows the scroll (once per frame). */
  protected onScroll(): void {
    cancelAnimationFrame(this.scrollFrame);
    this.scrollFrame = requestAnimationFrame(() => {
      const el = this.scroller()?.nativeElement;
      if (!el) return;
      const tops = [...el.querySelectorAll<HTMLElement>('[data-page]')].map((p) => p.offsetTop);
      this.currentIndex.set(currentPageIndex(tops, el.scrollTop, el.clientHeight));
    });
  }

  protected goToPage(index: number, instant = false): void {
    const target = clampPageIndex(index, this.pages().length);
    const el = this.scroller()?.nativeElement;
    const page = el?.querySelectorAll<HTMLElement>('[data-page]')[target];
    this.currentIndex.set(target);
    if (!el || !page) return;
    const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    // A document's first page brings its name into view too; 24 px is the scroller's padding.
    const anchor = this.pages()[target]?.page === 1 ? (page.closest('section') ?? page) : page;
    el.scrollTo({ top: anchor.offsetTop - 24, behavior: reduce || instant ? 'auto' : 'smooth' });
  }

  protected goToDocument(documentId: string): void {
    const first = this.pages().find((p) => p.documentId === documentId);
    if (first) this.goToPage(first.index);
  }

  /** A number typed in "Página [n] de N" is within the current document. */
  protected goToPageInDocument(page: number): void {
    const current = this.currentPage();
    if (!current) return;
    const inDoc = clampPageIndex(page - 1, current.pageCount);
    this.goToPage(current.index - (current.page - 1) + inDoc);
  }

  private syncSigners(ids: ReadonlySet<string>): void {
    if (!this.signerId() || !(this.senderSelected() || ids.has(this.signerId() as string))) {
      this.signerId.set(this.signers()[0]?.id ?? null);
    }
    const keep = (f: EditorField) => isSenderField(f) || ids.has(f.recipientId);
    if (this.history.current.every(keep) && this.saved.every(keep)) return;
    this.fields.set(this.history.retain(keep));
    this.saved = this.saved.filter(keep);
    if (this.selected() === null) this.selectedKey.set(null);
    this.canUndo.set(this.history.canUndo);
    this.canRedo.set(this.history.canRedo);
  }

  /* ───────────── rendering helpers ───────────── */

  protected tone(colour: string | null | undefined) {
    return signerTone(colour);
  }
  protected colourOf(recipientId: string): string | null {
    return this.envelope().recipients.find((r) => r.id === recipientId)?.colour ?? null;
  }
  protected signerNumber(recipientId: string): number {
    return this.signers().findIndex((s) => s.id === recipientId) + 1;
  }
  protected signerName(recipientId: string): string {
    if (recipientId === SENDER) return translate('fields.sender.filledBy');
    return this.signers().find((s) => s.id === recipientId)?.name ?? '';
  }
  protected countLabel(recipientId: string): string {
    const n = this.fields().filter((f) => f.recipientId === recipientId).length;
    if (recipientId === SENDER) {
      return n === 1
        ? translate('fields.sender.countOne')
        : translate('fields.sender.count', { n });
    }
    return n === 1 ? translate('fields.countOne') : translate('fields.count', { n });
  }
  protected isSender(f: EditorField): boolean {
    return isSenderField(f);
  }
  /** Under the label: the signer, or for a sender field its value on a draft (FR-05-054). */
  protected fieldSubtitle(f: EditorField): string {
    if (!isSenderField(f)) return this.signerName(f.recipientId);
    const value = f.senderKey && this.holdsValues ? this.valueOf(f.senderKey) : null;
    return value
      ? formatSenderValue({ type: f.type as SenderFieldType, decimals: f.decimals }, value)
      : translate('fields.sender.filledBy');
  }
  /** The value a draft holds for a key (null on a template). */
  protected valueOf(senderKey: string): string | null {
    return this.envelope().senderFields?.find((s) => s.key === senderKey)?.value ?? null;
  }
  /** FR-05-052: where else the same value appears, so the sender knows it is filled once. */
  protected sameKeyText(f: EditorField): string | null {
    if (!f.senderKey) return null;
    const pages = [
      ...new Set(
        this.fields()
          .filter((o) => o.key !== f.key && isSenderField(o) && o.senderKey === f.senderKey)
          .map((o) => o.page),
      ),
    ];
    if (pages.length === 0) return null;
    return pages.length === 1
      ? translate('templates.senderFields.sameKey', { n: pages[0] })
      : translate('templates.senderFields.sameKeyMany', { paginas: pageList(pages) });
  }
  protected readonly css = fieldColourCss;
  /** FR-09-007: the text a field shows on the page: the sender's value, else its label. */
  protected printed(f: EditorField): string | null {
    if (fieldStyling(f.type) !== 'text') return null;
    if (isSenderField(f) && f.senderKey && this.holdsValues && this.valueOf(f.senderKey)) {
      return this.fieldSubtitle(f);
    }
    return `${f.label || this.typeLabel(f.type)}${f.required ? '' : ' ?'}`;
  }
  protected otherStyled(f: EditorField): boolean {
    return this.fields().some(
      (o) => o.key !== f.key && o.documentId === f.documentId && fieldStyling(o.type) !== 'none',
    );
  }
  protected round(value: number): number {
    return Math.round(value);
  }
  protected typeLabel(type: FieldType): string {
    return translate(`field.type.${type}` as MessageKey);
  }
  protected fieldLabel(f: EditorField): string {
    const signer = this.signers().find((s) => s.id === f.recipientId);
    return `${f.label || this.typeLabel(f.type)} — ${signer?.name ?? ''}`;
  }
  protected fieldClasses(f: EditorField): string {
    const selected = this.selectedKey() === f.key ? ' ring-2 ring-focus' : '';
    if (isSenderField(f)) {
      // Sender fields read as the sender's, in a neutral colour (FRD-05 screens).
      const gap = fieldGap(f) ? 'border-warning' : 'border-ink-muted';
      return `${gap} border-dashed bg-surface-raised text-ink cursor-move touch-none${selected}`;
    }
    const t = this.tone(this.colourOf(f.recipientId));
    // A Lista still without its options is marked like an unfinished sender field.
    const border = fieldGap(f) ? 'border-warning border-dashed' : t.border;
    return `${border} ${t.fill} ${t.text} cursor-move touch-none${selected}`;
  }
  protected pageWidthPx(page: PageSize): number {
    // Pages keep their relative sizes: a Letter page at 100% is BASE_PAGE_PX wide.
    return Math.round((BASE_PAGE_PX * (page.width / 612) * this.zoom()) / 100);
  }
  protected fieldsOn(documentId: string, page: number): EditorField[] {
    return this.fields().filter((f) => f.documentId === documentId && f.page === page);
  }

  /* ───────────── placing ───────────── */

  /** Signer or sender: the palette follows, and a tool the new assignee cannot use is dropped. */
  protected pickAssignee(id: string): void {
    this.signerId.set(id);
    this.reuseKey.set(null);
    const tool = this.tool();
    if (tool && !this.paletteTypes().includes(tool)) this.tool.set(null);
  }

  protected pickTool(type: FieldType): void {
    const active = this.tool() === type && !this.reuseKey();
    this.reuseKey.set(null);
    this.tool.set(active ? null : type);
  }

  protected pickReuse(f: EditorField): void {
    if (this.reuseKey() === f.senderKey) {
      this.reuseKey.set(null);
      this.tool.set(null);
      return;
    }
    this.reuseKey.set(f.senderKey);
    this.tool.set(f.type);
  }

  protected onPaletteDrag(event: DragEvent, type: FieldType): void {
    event.dataTransfer?.setData(DRAG_TYPE, type);
    if (event.dataTransfer) event.dataTransfer.effectAllowed = 'copy';
  }

  protected onPageClick(event: MouseEvent, doc: WorkspaceDocument, page: number): void {
    const type = this.tool();
    if (!type) {
      this.selectedKey.set(null);
      return;
    }
    this.place(type, event, doc, page);
  }

  /** Keyboard placement: Enter on a focused page drops the tool at its centre. */
  protected onPageEnter(event: Event, doc: WorkspaceDocument, page: number): void {
    const type = this.tool();
    const size = doc.pages?.[page - 1];
    if (!type || !size || event.target !== event.currentTarget) return;
    event.preventDefault();
    this.placeAt(type, { x: size.width / 2, y: size.height / 2 }, doc, page);
  }

  protected onDrop(event: DragEvent, doc: WorkspaceDocument, page: number): void {
    event.preventDefault();
    const type = event.dataTransfer?.getData(DRAG_TYPE) as FieldType | undefined;
    if (type && this.paletteTypes().includes(type)) {
      this.reuseKey.set(null);
      this.place(type, event, doc, page);
    }
  }

  private place(type: FieldType, event: MouseEvent, doc: WorkspaceDocument, page: number): void {
    const size = doc.pages?.[page - 1];
    if (!size) return;
    const rect = (event.currentTarget as HTMLElement).getBoundingClientRect();
    const at = {
      x: ((event.clientX - rect.left) / rect.width) * size.width,
      y: ((event.clientY - rect.top) / rect.height) * size.height,
    };
    this.placeAt(type, at, doc, page);
  }

  private placeAt(
    type: FieldType,
    at: { x: number; y: number },
    doc: WorkspaceDocument,
    page: number,
  ): void {
    const recipientId = this.signerId();
    const size = doc.pages?.[page - 1];
    if (!recipientId || !size || !this.paletteTypes().includes(type)) return;
    const reuse = this.reuseKey();
    const like = reuse ? this.fields().find((f) => f.senderKey === reuse) : undefined;
    const field = placeField({ type, recipientId, documentId: doc.id, page }, at, size, like);
    this.commit([...this.fields(), field]);
    this.selectedKey.set(field.key);
    // FR-05-052: the key comes from the first name, so ask for it right away.
    if (isSenderField(field) && !like) {
      afterNextRender(
        () => document.querySelector<HTMLInputElement>('[data-sender-label]')?.focus(),
        { injector: this.injector },
      );
    }
  }

  /* ───────────── editing ───────────── */

  protected update(key: string, change: Partial<EditorField>): void {
    this.commit(this.fields().map((f) => (f.key === key ? { ...f, ...change } : f)));
  }

  /**
   * A sender field's settings apply to every placement of its key (BR-05-10).
   * A default the new settings no longer allow is dropped (BR-05-11).
   */
  protected updateSender(f: EditorField, change: SharedChange): void {
    const shared = f.senderKey;
    this.commit(
      this.fields().map((x) => {
        if (x.key !== f.key && !(shared && isSenderField(x) && x.senderKey === shared)) return x;
        const next = { ...x, ...change };
        if (next.defaultValue && !checkSenderValue(rulesOf(next), next.defaultValue).ok) {
          next.defaultValue = null;
        }
        return next;
      }),
    );
  }

  /** FR-05-054: the draft's value for a key, saved right away (not part of undo). */
  protected async setValue(senderKey: string, value: string | null): Promise<void> {
    this.valueError.set(null);
    try {
      await this.commands.setSenderValues(this.envelope().id, [{ key: senderKey, value }]);
    } catch (error) {
      const m = describeError(error);
      this.valueError.set(translate(m.key, m.params));
    }
  }

  protected optional(rules: SenderRules): SenderRules {
    return { ...rules, required: false };
  }

  protected numberOrNull(event: Event): number | null {
    const raw = (event.target as HTMLInputElement).value.trim();
    const n = Number(raw);
    return raw === '' || !Number.isFinite(n) ? null : n;
  }

  /** Lista: one option per line, blank lines and repeats dropped. */
  protected optionsOf(event: Event): string[] | null {
    const lines = (event.target as HTMLTextAreaElement).value
      .split('\n')
      .map((l) => l.trim())
      .filter(Boolean);
    return lines.length ? [...new Set(lines)] : null;
  }

  /** FR-09-007: applied to the field as it is now, so quick changes add up. */
  protected updateStyle(key: string, change: Partial<FieldStyle> | null): void {
    const f = this.fields().find((x) => x.key === key);
    if (!f) return;
    const next = normalizeFieldStyle(f.type, change && { ...f.style, ...change });
    if (next.ok) this.update(key, { style: next.style });
  }

  /** FR-09-008: one undoable action. */
  protected applyStyleToAll(f: EditorField): void {
    const { fields, count } = copyStyleToDocument(this.fields(), f);
    this.commit(fields);
    this.styleNote.set(translate('fields.style.applied', { n: count }));
  }

  protected duplicate(f: EditorField): void {
    const copy = duplicateField(f, this.pageOf(f));
    this.commit([...this.fields(), copy]);
    this.selectedKey.set(copy.key);
  }

  protected addToAllPages(f: EditorField): void {
    const doc = this.envelope().documents.find((d) => d.id === f.documentId);
    if (!doc?.pages) return;
    this.commit([...this.fields(), ...copyToAllPages(f, doc.pages)]);
  }

  protected remove(key: string): void {
    this.commit(this.fields().filter((f) => f.key !== key));
    this.selectedKey.set(null);
  }

  protected undo(): void {
    this.fields.set(this.history.undo());
    this.afterChange();
  }

  protected redo(): void {
    this.fields.set(this.history.redo());
    this.afterChange();
  }

  protected onKey(event: KeyboardEvent): void {
    const target = event.target as HTMLElement | null;
    if (target?.closest('input, select, textarea')) return;
    // Page Up / Page Down move a whole page, across documents.
    if (event.key === 'PageDown' || event.key === 'PageUp') {
      event.preventDefault();
      this.goToPage(this.currentIndex() + (event.key === 'PageDown' ? 1 : -1));
      return;
    }
    const mod = event.ctrlKey || event.metaKey;
    if (mod && event.key.toLowerCase() === 'z') {
      event.preventDefault();
      if (event.shiftKey) this.redo();
      else this.undo();
      return;
    }
    if (mod && event.key.toLowerCase() === 'y') {
      event.preventDefault();
      this.redo();
      return;
    }
    const f = this.selected();
    if (!f) return;
    if (event.key === 'Delete' || event.key === 'Backspace') {
      event.preventDefault();
      this.remove(f.key);
      return;
    }
    const step = event.shiftKey ? 10 : 1;
    const moves: Record<string, [number, number]> = {
      ArrowLeft: [-step, 0],
      ArrowRight: [step, 0],
      ArrowUp: [0, -step],
      ArrowDown: [0, step],
    };
    const move = moves[event.key];
    if (move) {
      event.preventDefault();
      this.update(f.key, clampToPage({ ...f, x: f.x + move[0], y: f.y + move[1] }, this.pageOf(f)));
    }
  }

  /* ───────────── move and resize ───────────── */

  protected startGesture(
    event: PointerEvent,
    f: EditorField,
    mode: Gesture['mode'],
    page: PageSize,
  ): void {
    if (event.button !== 0) return;
    const pageEl = (event.currentTarget as HTMLElement).closest('[data-page]');
    const width = pageEl?.getBoundingClientRect().width ?? this.pageWidthPx(page);
    this.selectedKey.set(f.key);
    this.gesture = {
      key: f.key,
      mode,
      startX: event.clientX,
      startY: event.clientY,
      origin: f,
      scale: width / page.width,
      page,
    };
  }

  private onGestureMove(event: PointerEvent): void {
    const g = this.gesture;
    if (!g) return;
    const dx = (event.clientX - g.startX) / g.scale;
    const dy = (event.clientY - g.startY) / g.scale;
    const next =
      g.mode === 'move'
        ? { ...g.origin, x: g.origin.x + dx, y: g.origin.y + dy }
        : { ...g.origin, width: g.origin.width + dx, height: g.origin.height + dy };
    const clamped = clampToPage(next, g.page);
    // Live preview only; the history gets one entry when the gesture ends.
    this.fields.update((list) => list.map((f) => (f.key === g.key ? clamped : f)));
  }

  private endGesture(): void {
    const g = this.gesture;
    this.gesture = null;
    if (!g) return;
    const moved = this.fields().find((f) => f.key === g.key);
    if (
      moved &&
      (moved.x !== g.origin.x ||
        moved.y !== g.origin.y ||
        moved.width !== g.origin.width ||
        moved.height !== g.origin.height)
    ) {
      this.commit(this.fields());
    }
  }

  private pageOf(f: EditorField): PageSize {
    const doc = this.envelope().documents.find((d) => d.id === f.documentId);
    return doc?.pages?.[f.page - 1] ?? { width: 612, height: 792 };
  }

  /* ───────────── history and saving ───────────── */

  private commit(next: EditorField[]): void {
    this.fields.set(this.history.push(next));
    this.afterChange();
  }

  private afterChange(): void {
    this.styleNote.set('');
    this.canUndo.set(this.history.canUndo);
    this.canRedo.set(this.history.canRedo);
    this.version++;
    this.dirty.set(true);
    clearTimeout(this.saveTimer);
    this.saveTimer = setTimeout(() => {
      this.saveTimer = undefined;
      void this.save();
    }, SAVE_DELAY_MS);
  }

  /** Saves are chained so two never overlap and each diffs against the last success. */
  private save(): Promise<void> {
    this.saveChain = this.saveChain.then(() => this.saveOnce());
    return this.saveChain;
  }

  private async saveOnce(): Promise<void> {
    const current = this.history.current;
    const version = this.version;
    const diff = diffFields(this.saved, current);
    const { deletes } = diff;
    // FR-05-051, FR-03-023: a sender field without its name, or a Lista without options, waits.
    const held = new Set(diff.upserts.filter((f) => fieldGap(f)).map((f) => f.key));
    const upserts = diff.upserts.filter((f) => !held.has(f.key));
    if (upserts.length === 0 && deletes.length === 0) {
      this.dirty.set(false);
      return;
    }
    const signerUpserts = upserts.filter((f) => !isSenderField(f));
    const senderUpserts = upserts.filter(isSenderField);
    const envelopeId = this.envelope().id;
    this.saving.set(true);
    try {
      if (deletes.length > 0) await this.commands.deleteFields(envelopeId, deletes);
      const saved = new Map<string, { id: string; senderKey?: string }>();
      if (signerUpserts.length > 0) {
        const ids = await this.commands.upsertFields(
          envelopeId,
          signerUpserts.map((f) => ({
            id: f.id ?? undefined,
            documentId: f.documentId,
            recipientId: f.recipientId,
            type: f.type,
            page: f.page,
            x: f.x,
            y: f.y,
            width: f.width,
            height: f.height,
            required: f.required,
            label: f.label,
            placeholder: f.placeholder,
            maxLength: f.maxLength,
            style: f.style,
            options: f.type === 'dropdown' && f.options ? [...f.options] : null,
          })),
        );
        signerUpserts.forEach((f, i) => saved.set(f.key, { id: ids[i] }));
      }
      if (senderUpserts.length > 0) {
        const rows = await this.commands.upsertSenderFields(
          envelopeId,
          senderUpserts.map((f) => senderInput(f)),
        );
        senderUpserts.forEach((f, i) =>
          saved.set(f.key, { id: rows[i].id, senderKey: rows[i].key }),
        );
      }
      this.history.assignSaved(saved);
      this.fields.update((list) => list.map((f) => withSaved(f, saved)));
      // What the server has now: held fields keep their last saved version, if any.
      const before = new Map(this.saved.map((f) => [f.key, f]));
      this.saved = current.flatMap((f) => {
        if (!held.has(f.key)) return [withSaved(f, saved)];
        const last = before.get(f.key);
        return last ? [last] : [];
      });
      this.saveError.set(null);
      this.dirty.set(this.version !== version);
      await this.commands.refresh(envelopeId);
    } catch (error) {
      const m = describeError(error);
      this.saveError.set(`${translate('editor.saveError')} ${translate(m.key, m.params)}`);
    } finally {
      this.saving.set(false);
    }
  }
}

/** The value rules of a sender field as the editor holds it. */
function rulesOf(f: EditorField): SenderRules {
  return {
    key: f.senderKey ?? f.key,
    label: f.label ?? '',
    type: f.type,
    required: f.required,
    placeholder: f.placeholder,
    maxLength: f.maxLength,
    multiline: f.multiline,
    minValue: f.minValue,
    maxValue: f.maxValue,
    decimals: f.decimals,
    options: f.options,
  };
}

/** FR-05-050..052: a sender field as the API takes it; no key yet means a new one from the name. */
function senderInput(f: EditorField) {
  return {
    id: f.id ?? undefined,
    documentId: f.documentId,
    key: f.senderKey ?? undefined,
    type: f.type as SenderFieldType,
    page: f.page,
    x: f.x,
    y: f.y,
    width: f.width,
    height: f.height,
    label: f.label ?? '',
    required: f.required,
    placeholder: f.placeholder,
    maxLength: f.maxLength,
    style: f.style,
    multiline: f.multiline,
    minValue: f.minValue,
    maxValue: f.maxValue,
    decimals: f.decimals,
    options: f.options ? [...f.options] : null,
    defaultValue: f.defaultValue,
  };
}
