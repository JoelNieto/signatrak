import { createHash, webcrypto, X509Certificate } from 'node:crypto';
import { beforeAll, describe, expect, it } from 'vitest';
import * as asn1js from 'asn1js';
import * as pkijs from 'pkijs';
import { PDFDocument, StandardFonts } from 'pdf-lib';
import { certificateFingerprint, sealCertificateStatus, sealPdf, type SealOptions } from './seal';
import { createSelfIssuedSeal, isTestSeal, localSealSigner, type SealKeyPair } from './seal-keys';

const options: SealOptions = {
  name: 'SignaTrak',
  reason: 'Sellado de sobre completado',
  location: 'Panamá',
  signedAt: new Date('2026-12-13T23:00:00Z'),
};

let keys: SealKeyPair;
beforeAll(async () => {
  pkijs.setEngine(
    'node',
    new pkijs.CryptoEngine({ name: 'node', crypto: webcrypto as unknown as Crypto }),
  );
  keys = await createSelfIssuedSeal({ now: new Date('2026-12-01T00:00:00Z') });
});

async function samplePdf(): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  doc.addPage([612, 792]).drawText('Contrato de arrendamiento', { x: 50, y: 700, size: 18, font });
  doc.addPage([612, 792]);
  return doc.save();
}

/** What a validator does: read /ByteRange, hash those bytes, check the CMS over them. */
async function inspect(bytes: Uint8Array) {
  const text = Buffer.from(bytes).toString('latin1');
  const range = /\/ByteRange \[ (\d+) (\d+) (\d+) (\d+) +\]/.exec(text);
  if (!range) throw new Error('no ByteRange');
  const [a, b, c, d] = range.slice(1).map(Number);
  const hex = text.slice(a + b + 1, c - 1).replace(/0+$/, '');
  const der = Buffer.from(hex.length % 2 ? `${hex}0` : hex, 'hex');
  const signed = Buffer.concat([
    Buffer.from(bytes.subarray(a, a + b)),
    Buffer.from(bytes.subarray(c, c + d)),
  ]);
  const contentInfo = pkijs.ContentInfo.fromBER(new Uint8Array(der).buffer);
  const signedData = new pkijs.SignedData({ schema: contentInfo.content });
  const verified = await signedData
    .verify({ signer: 0, data: new Uint8Array(signed).buffer, checkChain: false })
    .catch((error: Error) =>
      /digest doesn't match/.test(error.message) ? false : Promise.reject(error),
    );
  return { range: [a, b, c, d], text, signedData, verified };
}

describe('sealPdf', () => {
  it('FR-06-020: a PAdES B-B seal over the whole file that a CMS validator accepts', async () => {
    const sealed = await sealPdf(await samplePdf(), localSealSigner(keys), options);
    const { range, text, signedData, verified } = await inspect(sealed.bytes);

    expect(verified).toBe(true);
    expect(range[0]).toBe(0);
    expect(range[2] + range[3]).toBe(sealed.bytes.length); // nothing after the signature is unsigned
    expect(text).toContain('/SubFilter /ETSI.CAdES.detached');
    expect(text).toContain('/TransformMethod /DocMDP');
    expect(text).toMatch(/\/P 1\b/);
    expect(sealed.sha256).toBe(createHash('sha256').update(sealed.bytes).digest('hex'));

    // PAdES B-B: signing-certificate-v2 present, no signing-time attribute.
    const attrs = signedData.signerInfos[0].signedAttrs?.attributes.map((x) => x.type) ?? [];
    expect(attrs).toContain('1.2.840.113549.1.9.16.2.47');
    expect(attrs).not.toContain('1.2.840.113549.1.9.5');
    const sealedPdf = await PDFDocument.load(sealed.bytes);
    expect(sealedPdf.getPageCount()).toBe(2);
  });

  it('AC-06-06: changing one byte of the sealed file breaks the seal', async () => {
    const sealed = await sealPdf(await samplePdf(), localSealSigner(keys), options);
    const tampered = Buffer.from(sealed.bytes);
    const at = tampered.toString('latin1').indexOf('/Producer');
    expect(at).toBeGreaterThan(0);
    tampered[at + 1] = 'p'.charCodeAt(0); // inside the signed range, before the signature

    const { verified } = await inspect(tampered);
    expect(verified).toBe(false);
  });

  it('FR-06-022: the seal names SignaTrak, its reason and Panamá', async () => {
    const sealed = await sealPdf(await samplePdf(), localSealSigner(keys), options);
    const text = Buffer.from(sealed.bytes).toString('latin1');
    expect(text).toContain('/Name (SignaTrak)');
    expect(text).toContain('/Reason (Sellado de sobre completado)');
    expect(text).toMatch(/\/Location \(Panam/);
  });
});

describe('self-issued seal certificate', () => {
  it('AC-06-19: is marked as a test seal and is usable for document signing', () => {
    const cert = new X509Certificate(keys.certificatePem);
    expect(cert.subject).toContain('CN=SignaTrak (sello de prueba)');
    expect(isTestSeal(new Uint8Array(cert.raw))).toBe(true);
    expect(cert.keyUsage).toEqual(expect.arrayContaining(['1.2.840.113583.1.1.5']));
    expect(certificateFingerprint(new Uint8Array(cert.raw))).toMatch(/^[0-9a-f]{64}$/);
    const parsed = pkijs.Certificate.fromBER(new Uint8Array(cert.raw).buffer);
    expect(parsed.issuer.typesAndValues.at(-1)?.value).toBeInstanceOf(asn1js.Utf8String);
  });

  it('BR-06-09: reports expiring within 30 days and expired', () => {
    const der = new Uint8Array(new X509Certificate(keys.certificatePem).raw);
    const validTo = new Date(new X509Certificate(keys.certificatePem).validTo);
    expect(sealCertificateStatus(der, new Date('2026-12-13T00:00:00Z'))).toBe('valid');
    expect(sealCertificateStatus(der, new Date(validTo.getTime() - 10 * 86_400_000))).toBe(
      'expiringSoon',
    );
    expect(sealCertificateStatus(der, new Date(validTo.getTime() + 1000))).toBe('expired');
    expect(sealCertificateStatus(der, new Date('2026-11-01T00:00:00Z'))).toBe('notYetValid');
  });
});
