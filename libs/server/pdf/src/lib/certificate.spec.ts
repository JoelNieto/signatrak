import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { PDFDocument, StandardFonts } from 'pdf-lib';
import {
  formatVerificationCode,
  joinForSealing,
  renderCertificate,
  type CertificateData,
} from './certificate';
import { openWithPdfJs } from './pdfjs';

const logoSvg = readFileSync(
  join(__dirname, '../../../../../apps/web/public/logos/signatrak-horizontal-color.svg'),
  'utf8',
);

async function certificateFixture(
  overrides: Partial<CertificateData> = {},
): Promise<CertificateData> {
  const { createCanvas } = await import('@napi-rs/canvas');
  const canvas = createCanvas(300, 100);
  const ctx = canvas.getContext('2d');
  ctx.strokeStyle = '#15132e';
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.moveTo(10, 80);
  ctx.bezierCurveTo(80, 10, 160, 90, 290, 20);
  ctx.stroke();
  const at = (iso: string) => new Date(iso);
  return {
    envelope: {
      id: '0193b6a2-7c1e-7b4e-9a51-3f2d8c4e5a10',
      title: 'Contrato de arrendamiento — Local 4',
      senderName: 'Marta Ríos',
      senderEmail: 'marta@notaria.com.pa',
      organizationName: 'Notaría Central',
      sentAt: at('2026-12-10T14:00:00Z'),
      completedAt: at('2026-12-13T02:12:00Z'),
    },
    documents: [
      {
        name: 'Contrato.pdf',
        pageCount: 3,
        hashAtSend: 'a'.repeat(64),
        completedSha256: 'b'.repeat(64),
      },
    ],
    signers: [
      {
        name: 'Ana Pérez Núñez',
        email: 'ana@cliente.com',
        verification: 'email',
        destination: 'a***@cliente.com',
        ip: '200.1.2.3',
        userAgent:
          'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36',
        consentVersion: '1',
        viewedAt: at('2026-12-13T02:05:00Z'),
        consentedAt: at('2026-12-13T02:06:00Z'),
        signedAt: at('2026-12-13T02:12:00Z'),
        signaturePng: await canvas.encode('png'),
      },
    ],
    copies: [{ name: 'Luis Gómez', email: 'luis@cliente.com' }],
    events: [
      {
        occurredAt: at('2026-12-10T14:00:00Z'),
        type: 'envelope.sent',
        actor: 'Marta Ríos',
        ip: '190.0.0.10',
      },
      {
        occurredAt: at('2026-12-13T02:05:00Z'),
        type: 'recipient.viewed',
        actor: 'Ana Pérez Núñez',
        ip: '200.1.2.3',
      },
      {
        occurredAt: at('2026-12-13T02:12:00Z'),
        type: 'recipient.signed',
        actor: 'Ana Pérez Núñez',
        ip: '200.1.2.3',
      },
      { occurredAt: at('2026-12-13T02:12:00Z'), type: 'envelope.completed', actor: null, ip: null },
    ],
    verification: { code: '7K3M9Q2XJ4WD', url: 'https://app.signatrak.com/verificar' },
    testSeal: true,
    logoSvg,
    ...overrides,
  };
}

async function textOf(bytes: Uint8Array): Promise<string> {
  const { pdf, close } = await openWithPdfJs(bytes);
  try {
    const parts: string[] = [];
    for (let n = 1; n <= pdf.numPages; n++) {
      const content = await (await pdf.getPage(n)).getTextContent();
      parts.push(content.items.map((i) => ('str' in i ? i.str : '')).join(' '));
    }
    return parts.join('\n');
  } finally {
    await close();
  }
}

describe('renderCertificate', () => {
  it('FR-06-030..033: lists the envelope, documents, signers with evidence, events and the code', async () => {
    const cert = await renderCertificate(await certificateFixture());
    const text = await textOf(cert.bytes);

    expect(text).toContain('Certificado de finalización');
    expect(text).toContain('Contrato de arrendamiento');
    expect(text).toContain('Notaría Central');
    expect(text).toContain('a'.repeat(40)); // hash at send, wrapped or not
    expect(text).toContain('Ana Pérez Núñez');
    expect(text).toContain('Código enviado por correo a a***@cliente.com');
    expect(text).toContain('200.1.2.3');
    expect(text).toContain('12/12/2026 21:12 (Panamá) · 13/12/2026 02:12 UTC'); // BR-06-08
    expect(text).toContain('Documento firmado');
    expect(text).toContain('Luis Gómez');
    expect(text).toContain('7K3M-9Q2X-J4WD');
    expect(text).toContain('Sellado por SignaTrak');
    expect(cert.sha256).toBe(createHash('sha256').update(cert.bytes).digest('hex'));
  });

  it('AC-06-19: a test seal is marked on every page', async () => {
    const many = await certificateFixture();
    many.events = Array.from({ length: 120 }, (_, i) => ({
      occurredAt: new Date(Date.UTC(2026, 11, 13, 2, i % 60)),
      type: 'field.signed',
      actor: 'Ana Pérez Núñez',
      ip: '200.1.2.3',
    }));
    const cert = await renderCertificate(many);
    expect(cert.pageCount).toBeGreaterThan(1);
    const { pdf, close } = await openWithPdfJs(cert.bytes);
    try {
      for (let n = 1; n <= pdf.numPages; n++) {
        const items = (await (await pdf.getPage(n)).getTextContent()).items;
        const text = items.map((i) => ('str' in i ? i.str : '')).join(' ');
        expect(text).toContain('Sello de prueba: este documento no tiene validez.');
        expect(text).toContain(`Página ${n} de ${pdf.numPages}`);
      }
    } finally {
      await close();
    }
  });

  it('has no test-seal mark when sealed with a real certificate', async () => {
    const cert = await renderCertificate(await certificateFixture({ testSeal: false }));
    expect(await textOf(cert.bytes)).not.toContain('Sello de prueba');
  });

  it('replaces characters the standard fonts cannot draw instead of failing', async () => {
    const data = await certificateFixture();
    data.signers[0].name = 'Ana 李 Pérez';
    const text = await textOf((await renderCertificate(data)).bytes);
    expect(text).toContain('Ana ? Pérez');
  });
});

describe('joinForSealing', () => {
  it('FR-06-012: documents in order, then the certificate pages', async () => {
    const make = async (label: string, pages: number) => {
      const doc = await PDFDocument.create();
      const font = await doc.embedFont(StandardFonts.Helvetica);
      for (let i = 0; i < pages; i++)
        doc.addPage().drawText(`${label} ${i + 1}`, { x: 50, y: 700, font });
      return doc.save();
    };
    const cert = await renderCertificate(await certificateFixture());
    const joined = await joinForSealing([await make('Uno', 2), await make('Dos', 1)], cert.bytes, {
      title: 'Contrato',
      completedAt: new Date('2026-12-13T02:12:00Z'),
    });
    const { pdf, close } = await openWithPdfJs(joined);
    try {
      expect(pdf.numPages).toBe(3 + cert.pageCount);
      const first = async (n: number) =>
        (await (await pdf.getPage(n)).getTextContent()).items
          .map((i) => ('str' in i ? i.str : ''))
          .join(' ');
      expect(await first(1)).toContain('Uno 1');
      expect(await first(3)).toContain('Dos 1');
      expect(await first(4)).toContain('Certificado de finalización');
    } finally {
      await close();
    }
  });
});

describe('formatVerificationCode', () => {
  it('BR-06-04: groups 12 characters as XXXX-XXXX-XXXX', () => {
    expect(formatVerificationCode('7k3m9q2xj4wd')).toBe('7K3M-9Q2X-J4WD');
  });
});
