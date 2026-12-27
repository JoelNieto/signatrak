import { createHash } from 'node:crypto';
import {
  PDFDocument,
  rgb,
  StandardFonts,
  type Color,
  type PDFFont,
  type PDFImage,
  type PDFPage,
} from 'pdf-lib';
import QRCode from 'qrcode';
import {
  formatDateTime,
  formatDateTimeUtc,
  isMessageKey,
  translate,
  type MessageKey,
} from '@signatrak/shared/i18n';
import { TextFonts } from './text-fonts';
import { formatVerificationCode } from '@signatrak/shared/domain';

/** Everything the certificate of completion shows (FR-06-030..033). */
export interface CertificateData {
  envelope: {
    id: string;
    title: string;
    senderName: string;
    senderEmail: string;
    organizationName: string;
    sentAt: Date;
    completedAt: Date;
  };
  documents: {
    name: string;
    pageCount: number;
    hashAtSend: string;
    completedSha256: string;
  }[];
  /** In routing order. */
  signers: {
    name: string;
    email: string;
    verification: 'email' | 'sms' | 'member';
    /** Masked, as FRD-04 shows it (BR-06-06 applies to the public page only). */
    destination: string;
    ip: string | null;
    userAgent: string | null;
    consentVersion: string | null;
    viewedAt: Date | null;
    consentedAt: Date | null;
    signedAt: Date;
    signaturePng: Uint8Array | null;
  }[];
  copies: { name: string; email: string }[];
  /** FR-06-032: every event up to `envelope.completed`, oldest first. */
  events: { occurredAt: Date; type: string; actor: string | null; ip: string | null }[];
  verification: {
    /** BR-06-04, shown as XXXX-XXXX-XXXX. */
    code: string;
    /** The verification page; the QR code opens `{url}/{code}` (FR-06-055). */
    url: string;
  };
  /** AC-06-19: a self-issued seal is marked on every page. */
  testSeal: boolean;
  /** The SignaTrak logo file (never retyped); its paths are drawn as vectors. */
  logoSvg: string;
}

export interface CertificatePdf {
  bytes: Uint8Array;
  /** SHA-256 hex of the standalone copy (CompletedArtifact.certificateHash). */
  sha256: string;
  pageCount: number;
}

/** Design-system tokens (libs/web/ui/src/styles/tokens.css, light theme). */
const COLOR = {
  ink: hex('#15132e'),
  muted: hex('#56536f'),
  brand: hex('#3730a3'),
  line: hex('#d9d7e6'),
  seal: hex('#b7871a'),
  sealText: hex('#7a5a0e'),
  danger: hex('#b42318'),
};

const PAGE = { width: 612, height: 792, margin: 50 };
const FOOTER_SPACE = 36;

/**
 * FR-06-030..034: renders the certificate of completion as its own PDF, in
 * Spanish (XR-01), with times in America/Panama and UTC (BR-06-08). It is
 * appended to the joined documents before sealing, and also offered alone.
 */
export async function renderCertificate(data: CertificateData): Promise<CertificatePdf> {
  const doc = await PDFDocument.create();
  doc.setTitle(`${translate('certificate.title')} · ${data.envelope.title}`);
  doc.setProducer('SignaTrak');
  doc.setCreator('SignaTrak');
  doc.setCreationDate(data.envelope.completedAt);
  doc.setModificationDate(data.envelope.completedAt);

  const fonts = new TextFonts(doc);
  const everything = textsOf(data);
  for (const name of Object.values(FONT)) await fonts.load(name, everything);
  const w = new Writer(doc, fonts);
  w.newPage();
  w.logo(data.logoSvg);
  w.heading(translate('certificate.title'), 20);
  if (data.testSeal) w.banner(translate('certificate.testSeal'));
  w.paragraph(translate('certificate.intro'), { color: COLOR.muted });
  w.gap(8);

  const time = (at: Date) =>
    translate('certificate.time', { local: formatDateTime(at), utc: formatDateTimeUtc(at) });

  w.section(translate('certificate.section.envelope'));
  w.row(translate('certificate.envelope.title'), data.envelope.title);
  w.row(translate('certificate.envelope.id'), data.envelope.id, { mono: true });
  w.row(
    translate('certificate.envelope.sender'),
    `${data.envelope.senderName} <${data.envelope.senderEmail}>`,
  );
  w.row(translate('certificate.envelope.organization'), data.envelope.organizationName);
  w.row(translate('certificate.envelope.sent'), time(data.envelope.sentAt));
  w.row(translate('certificate.envelope.completed'), time(data.envelope.completedAt));

  w.section(translate('certificate.section.documents'));
  data.documents.forEach((d, i) => {
    w.keepTogether(64);
    w.paragraph(
      `${i + 1}. ${d.name} · ${translate('certificate.document.pages', { n: d.pageCount })}`,
      {
        font: 'bold',
      },
    );
    w.row(translate('certificate.document.hashAtSend'), d.hashAtSend, { mono: true });
    w.row(translate('certificate.document.hashCompleted'), d.completedSha256, { mono: true });
    w.gap(4);
  });

  w.section(translate('certificate.section.signers'));
  for (const s of data.signers) {
    w.keepTogether(170);
    w.paragraph(`${s.name} <${s.email}>`, { font: 'bold' });
    w.row(
      translate('certificate.signer.verification'),
      translate(`certificate.signer.verification.${s.verification}`, { destino: s.destination }),
    );
    if (s.ip) w.row(translate('certificate.signer.ip'), s.ip);
    if (s.userAgent) w.row(translate('certificate.signer.device'), s.userAgent, { size: 8 });
    if (s.consentVersion) {
      w.row(
        translate('certificate.signer.consent'),
        translate('certificate.signer.consentVersion', { version: s.consentVersion }),
      );
    }
    if (s.viewedAt) w.row(translate('certificate.signer.viewed'), time(s.viewedAt));
    if (s.consentedAt) w.row(translate('certificate.signer.consented'), time(s.consentedAt));
    w.row(translate('certificate.signer.signed'), time(s.signedAt));
    if (s.signaturePng) {
      await w.image(translate('certificate.signer.signature'), s.signaturePng, 160, 48);
    }
    w.gap(8);
  }

  if (data.copies.length > 0) {
    w.section(translate('certificate.section.copies'));
    for (const c of data.copies) w.paragraph(`${c.name} <${c.email}>`);
  }

  w.section(translate('certificate.section.events'));
  for (const e of data.events) {
    const key = `audit.${e.type}`;
    const what = isMessageKey(key) ? translate(key as MessageKey) : e.type;
    const who = [e.actor, e.ip ? translate('audit.actor.ip', { ip: e.ip }) : null]
      .filter(Boolean)
      .join(' · ');
    w.event(time(e.occurredAt), who ? `${what} · ${who}` : what);
  }

  const code = formatVerificationCode(data.verification.code);
  w.section(translate('certificate.section.verification'));
  w.keepTogether(110);
  const qrTop = w.y;
  w.row(translate('certificate.verification.code'), code, { mono: true, valueFont: 'bold' });
  w.paragraph(translate('certificate.verification.how', { url: data.verification.url }), {
    color: COLOR.muted,
    width: PAGE.width - PAGE.margin * 2 - 110,
  });
  w.sealMark(translate('certificate.sealMark'));
  await w.qr(`${data.verification.url}/${code}`, PAGE.width - PAGE.margin - 92, qrTop, 92);

  w.footers(
    (n, total) => translate('certificate.footer', { n, total, codigo: code }),
    data.testSeal,
  );

  const bytes = await doc.save({ useObjectStreams: false });
  return {
    bytes,
    sha256: createHash('sha256').update(bytes).digest('hex'),
    pageCount: doc.getPageCount(),
  };
}

/**
 * FR-06-012: the documents in their order, then the certificate pages, in one
 * PDF ready to seal.
 */
export async function joinForSealing(
  documents: readonly Uint8Array[],
  certificate: Uint8Array,
  meta: { title: string; completedAt: Date },
): Promise<Uint8Array> {
  const out = await PDFDocument.create();
  out.setTitle(meta.title);
  out.setProducer('SignaTrak');
  out.setCreator('SignaTrak');
  out.setCreationDate(meta.completedAt);
  out.setModificationDate(meta.completedAt);
  for (const bytes of [...documents, certificate]) {
    const source = await PDFDocument.load(bytes, { updateMetadata: false });
    const pages = await out.copyPages(source, source.getPageIndices());
    for (const page of pages) out.addPage(page);
  }
  return out.save({ useObjectStreams: false });
}

const FONT = {
  regular: StandardFonts.Helvetica,
  bold: StandardFonts.HelveticaBold,
  mono: StandardFonts.Courier,
} as const;
type FontName = keyof typeof FONT;

/** Every text the certificate may print, to know which fonts it needs (BR-09-11). */
function textsOf(value: unknown): string {
  if (typeof value === 'string') return value;
  if (!value || typeof value !== 'object' || value instanceof Uint8Array) return '';
  return Object.values(value).map(textsOf).join('');
}

/** A small top-to-bottom layout helper with page breaks. */
class Writer {
  y = 0;
  private page!: PDFPage;
  private readonly pages: PDFPage[] = [];
  private readonly contentWidth = PAGE.width - PAGE.margin * 2;

  constructor(
    private readonly doc: PDFDocument,
    private readonly fonts: TextFonts,
  ) {}

  newPage(): void {
    this.page = this.doc.addPage([PAGE.width, PAGE.height]);
    this.pages.push(this.page);
    this.y = PAGE.height - PAGE.margin;
  }

  gap(points: number): void {
    this.y -= points;
  }

  /** Starts a new page when less than `height` points are left. */
  keepTogether(height: number): void {
    if (this.y - height < PAGE.margin + FOOTER_SPACE) this.newPage();
  }

  logo(svg: string): void {
    const viewBox = /viewBox="([\d.\s-]+)"/.exec(svg)?.[1].trim().split(/\s+/).map(Number);
    if (!viewBox) return;
    const [vx, vy, , vh] = viewBox;
    const height = 26;
    const scale = height / vh;
    for (const match of svg.matchAll(/<path\b([^>]*)>/g)) {
      const attrs = match[1];
      const d = /\bd="([^"]+)"/.exec(attrs)?.[1];
      if (!d) continue;
      const fill = /\bfill="(#[0-9a-fA-F]{6})"/.exec(attrs)?.[1];
      const stroke = /\bstroke="(#[0-9a-fA-F]{6})"/.exec(attrs)?.[1];
      const strokeWidth = Number(/\bstroke-width="([\d.]+)"/.exec(attrs)?.[1] ?? 1);
      this.page.drawSvgPath(d, {
        x: PAGE.margin - vx * scale,
        y: this.y + vy * scale,
        scale,
        color: fill ? hex(fill) : undefined,
        borderColor: stroke ? hex(stroke) : undefined,
        borderWidth: stroke ? strokeWidth * scale : undefined,
        borderLineCap: stroke ? 1 : undefined,
      });
    }
    this.y -= vh * scale + 18;
  }

  heading(text: string, size: number): void {
    this.y -= size;
    const { font, text: printed } = this.fonts.pick(FONT.bold, text);
    this.page.drawText(printed, {
      x: PAGE.margin,
      y: this.y,
      size,
      font,
      color: COLOR.ink,
    });
    this.y -= 10;
  }

  banner(text: string): void {
    const size = 10;
    this.page.drawRectangle({
      x: PAGE.margin,
      y: this.y - 20,
      width: this.contentWidth,
      height: 20,
      borderColor: COLOR.danger,
      borderWidth: 1,
    });
    const { font, text: printed } = this.fonts.pick(FONT.bold, text);
    this.page.drawText(printed, {
      x: PAGE.margin + 8,
      y: this.y - 14,
      size,
      font,
      color: COLOR.danger,
    });
    this.y -= 30;
  }

  section(title: string): void {
    this.keepTogether(60);
    this.y -= 14;
    const { font, text: printed } = this.fonts.pick(FONT.bold, title);
    this.page.drawText(printed, {
      x: PAGE.margin,
      y: this.y,
      size: 12,
      font,
      color: COLOR.brand,
    });
    this.y -= 6;
    this.page.drawLine({
      start: { x: PAGE.margin, y: this.y },
      end: { x: PAGE.width - PAGE.margin, y: this.y },
      thickness: 0.5,
      color: COLOR.line,
    });
    this.y -= 12;
  }

  paragraph(
    text: string,
    options: { font?: FontName; size?: number; color?: Color; width?: number } = {},
  ): void {
    const size = options.size ?? 9.5;
    const width = options.width ?? this.contentWidth;
    const { font, lines } = this.wrap(text, options.font ?? 'regular', size, width);
    for (const line of lines) {
      this.keepTogether(size + 4);
      this.page.drawText(line, {
        x: PAGE.margin,
        y: this.y - size,
        size,
        font,
        color: options.color ?? COLOR.ink,
      });
      this.y -= size + 3.5;
    }
  }

  row(
    label: string,
    value: string,
    options: { mono?: boolean; size?: number; valueFont?: FontName } = {},
  ): void {
    const labelWidth = 150;
    const name: FontName = options.valueFont ?? (options.mono ? 'mono' : 'regular');
    const size = options.size ?? (options.mono ? 8.5 : 9.5);
    const wrapped = this.wrap(value, name, size, this.contentWidth - labelWidth);
    const lines = wrapped.lines;
    this.keepTogether(lines.length * (size + 3.5) + 2);
    const { font, text: printed } = this.fonts.pick(FONT.regular, label);
    this.page.drawText(printed, {
      x: PAGE.margin,
      y: this.y - 9.5,
      size: 9,
      font,
      color: COLOR.muted,
    });
    for (const line of lines) {
      this.page.drawText(line, {
        x: PAGE.margin + labelWidth,
        y: this.y - size,
        size,
        font: wrapped.font,
        color: COLOR.ink,
      });
      this.y -= size + 3.5;
    }
    this.y -= 2;
  }

  event(when: string, what: string): void {
    const size = 8;
    const whenWidth = 210;
    const wrapped = this.wrap(what, 'regular', size, this.contentWidth - whenWidth);
    const lines = wrapped.lines;
    this.keepTogether(lines.length * (size + 3) + 2);
    const { font, text: printed } = this.fonts.pick(FONT.regular, when);
    this.page.drawText(printed, {
      x: PAGE.margin,
      y: this.y - size,
      size,
      font,
      color: COLOR.muted,
    });
    for (const line of lines) {
      this.page.drawText(line, {
        x: PAGE.margin + whenWidth,
        y: this.y - size,
        size,
        font: wrapped.font,
        color: COLOR.ink,
      });
      this.y -= size + 3;
    }
    this.y -= 2;
  }

  async image(label: string, png: Uint8Array, maxWidth: number, maxHeight: number): Promise<void> {
    const image: PDFImage = await this.doc.embedPng(png);
    const scale = Math.min(maxWidth / image.width, maxHeight / image.height);
    this.keepTogether(maxHeight + 6);
    const { font, text: printed } = this.fonts.pick(FONT.regular, label);
    this.page.drawText(printed, {
      x: PAGE.margin,
      y: this.y - 9.5,
      size: 9,
      font,
      color: COLOR.muted,
    });
    this.page.drawImage(image, {
      x: PAGE.margin + 150,
      y: this.y - image.height * scale,
      width: image.width * scale,
      height: image.height * scale,
    });
    this.y -= Math.max(image.height * scale, 12) + 4;
  }

  /** XR-13: Seal Gold only for the seal mark. */
  sealMark(text: string): void {
    this.y -= 6;
    const r = 9;
    this.page.drawCircle({
      x: PAGE.margin + r,
      y: this.y - r,
      size: r,
      borderColor: COLOR.seal,
      borderWidth: 1.5,
    });
    this.page.drawLine({
      start: { x: PAGE.margin + r - 4, y: this.y - r },
      end: { x: PAGE.margin + r - 1, y: this.y - r - 3.5 },
      thickness: 1.5,
      color: COLOR.seal,
    });
    this.page.drawLine({
      start: { x: PAGE.margin + r - 1, y: this.y - r - 3.5 },
      end: { x: PAGE.margin + r + 4.5, y: this.y - r + 4 },
      thickness: 1.5,
      color: COLOR.seal,
    });
    const { font, text: printed } = this.fonts.pick(FONT.bold, text);
    this.page.drawText(printed, {
      x: PAGE.margin + r * 2 + 6,
      y: this.y - r - 3.5,
      size: 10,
      font,
      color: COLOR.sealText,
    });
    this.y -= r * 2 + 6;
  }

  async qr(text: string, x: number, top: number, size: number): Promise<void> {
    const qr = QRCode.create(text, { errorCorrectionLevel: 'M' });
    const n = qr.modules.size;
    const cell = size / (n + 2); // one quiet-zone module each side
    for (let row = 0; row < n; row++) {
      for (let col = 0; col < n; col++) {
        if (!qr.modules.get(row, col)) continue;
        this.page.drawRectangle({
          x: x + (col + 1) * cell,
          y: top - (row + 2) * cell,
          // A hair of overlap so rasterizers leave no seams between modules.
          width: cell + 0.15,
          height: cell + 0.15,
          color: COLOR.ink,
        });
      }
    }
  }

  footers(text: (n: number, total: number) => string, testSeal: boolean): void {
    this.pages.forEach((page, i) => {
      const line = this.fonts.pick(FONT.regular, text(i + 1, this.pages.length));
      page.drawText(line.text, {
        x: PAGE.margin,
        y: PAGE.margin - 20,
        size: 8,
        font: line.font,
        color: COLOR.muted,
      });
      if (testSeal && i > 0) {
        const banner = this.fonts.pick(FONT.bold, translate('certificate.testSeal'));
        page.drawText(banner.text, {
          x: PAGE.margin,
          y: PAGE.height - PAGE.margin + 16,
          size: 9,
          font: banner.font,
          color: COLOR.danger,
        });
      }
    });
  }

  /** Greedy word wrap; long tokens (hashes, user agents) break anywhere. */
  private wrap(
    text: string,
    name: FontName,
    size: number,
    width: number,
  ): { font: PDFFont; lines: string[] } {
    const { font: f, text: printed } = this.fonts.pick(FONT[name], text);
    const lines: string[] = [];
    let current = '';
    for (const word of printed.split(/\s+/).filter(Boolean)) {
      const candidate = current ? `${current} ${word}` : word;
      if (f.widthOfTextAtSize(candidate, size) <= width) {
        current = candidate;
        continue;
      }
      if (current) lines.push(current);
      let rest = word;
      while (f.widthOfTextAtSize(rest, size) > width) {
        let cut = rest.length - 1;
        while (cut > 1 && f.widthOfTextAtSize(rest.slice(0, cut), size) > width) cut--;
        lines.push(rest.slice(0, cut));
        rest = rest.slice(cut);
      }
      current = rest;
    }
    if (current) lines.push(current);
    return { font: f, lines: lines.length ? lines : [''] };
  }
}

function hex(value: string): ReturnType<typeof rgb> {
  const n = Number.parseInt(value.slice(1), 16);
  return rgb(((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255);
}
