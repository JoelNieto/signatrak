import { createHash, X509Certificate } from 'node:crypto';
import * as asn1js from 'asn1js';
import * as pkijs from 'pkijs';
import { PDFDocument, PDFHexString, PDFName, PDFNumber, PDFString } from 'pdf-lib';

/**
 * The platform seal (FR-06-020, FR-06-023). The private key stays behind
 * `sign`: a local key now (self-issued, Decisions), a KMS or HSM later.
 */
export interface SealSigner {
  /** DER of the seal certificate. */
  certificate: Uint8Array;
  /** DER of intermediate certificates, issuer first; empty when self-issued. */
  chain: readonly Uint8Array[];
  /** RSASSA-PKCS1-v1_5 with SHA-256 over `data`. */
  sign(data: Uint8Array): Promise<Uint8Array>;
}

export interface SealOptions {
  /** FR-06-022 */
  name: string;
  reason: string;
  location: string;
  /** The claimed signing time (/M); PAdES B-B carries no signing-time attribute. */
  signedAt: Date;
}

export interface SealedPdf {
  bytes: Uint8Array;
  /** SHA-256 hex of `bytes`: the envelope's final hash (FR-06-013). */
  sha256: string;
}

const OID = {
  data: '1.2.840.113549.1.7.1',
  signedData: '1.2.840.113549.1.7.2',
  contentType: '1.2.840.113549.1.9.3',
  messageDigest: '1.2.840.113549.1.9.4',
  signingCertificateV2: '1.2.840.113549.1.9.16.2.47',
  sha256: '2.16.840.1.101.3.4.2.1',
  sha256WithRsa: '1.2.840.113549.1.1.11',
} as const;

/** Bytes reserved for the CMS signature: room for a 4096-bit key, a chain and a later timestamp. */
const CONTENTS_BYTES = 16_384;
const BYTE_RANGE_PLACEHOLDER = '**********';

/**
 * FR-06-020: applies a PAdES baseline B-B signature (ETSI EN 319 142-1) over
 * the whole file: SubFilter ETSI.CAdES.detached, SHA-256, an ESS
 * signing-certificate-v2 attribute, and DocMDP P=1 so any later change
 * invalidates the seal. The seal field is invisible; the certificate pages
 * carry the visible seal mark.
 */
export async function sealPdf(
  pdfBytes: Uint8Array,
  signer: SealSigner,
  options: SealOptions,
): Promise<SealedPdf> {
  const prepared = await withSignaturePlaceholder(pdfBytes, options);
  const { byteRange, contentsStart, contentsEnd } = locatePlaceholder(prepared);
  const withRange = writeByteRange(prepared, byteRange);

  const signedContent = Buffer.concat([
    withRange.subarray(byteRange[0], byteRange[0] + byteRange[1]),
    withRange.subarray(byteRange[2], byteRange[2] + byteRange[3]),
  ]);
  const cms = await buildCms(signedContent, signer);
  const hex = Buffer.from(cms).toString('hex');
  if (hex.length > contentsEnd - contentsStart - 2) {
    throw new Error('seal signature does not fit the reserved space');
  }
  const contents = `<${hex.padEnd(contentsEnd - contentsStart - 2, '0')}>`;
  const bytes = Buffer.from(withRange);
  bytes.write(contents, contentsStart, 'latin1');
  return { bytes, sha256: createHash('sha256').update(bytes).digest('hex') };
}

/** SHA-256 hex of the DER certificate, stored as `sealCertificateFingerprint`. */
export function certificateFingerprint(der: Uint8Array): string {
  return createHash('sha256').update(der).digest('hex');
}

export type SealCertificateStatus = 'valid' | 'expiringSoon' | 'expired' | 'notYetValid';

/** BR-06-09: alert within 30 days of expiry; refuse to seal once expired. */
export function sealCertificateStatus(der: Uint8Array, now = new Date()): SealCertificateStatus {
  const cert = new X509Certificate(Buffer.from(der));
  const from = new Date(cert.validFrom);
  const to = new Date(cert.validTo);
  if (now < from) return 'notYetValid';
  if (now >= to) return 'expired';
  return to.getTime() - now.getTime() <= 30 * 86_400_000 ? 'expiringSoon' : 'valid';
}

async function withSignaturePlaceholder(
  pdfBytes: Uint8Array,
  options: SealOptions,
): Promise<Buffer> {
  const doc = await PDFDocument.load(pdfBytes, { updateMetadata: false });
  const context = doc.context;
  const placeholder = PDFName.of(BYTE_RANGE_PLACEHOLDER);

  const transformParams = context.obj({ Type: 'TransformParams', P: 1, V: PDFName.of('1.2') });
  const reference = context.obj({
    Type: 'SigRef',
    TransformMethod: 'DocMDP',
    TransformParams: transformParams,
  });
  const signature = context.obj({
    Type: 'Sig',
    Filter: 'Adobe.PPKLite',
    SubFilter: 'ETSI.CAdES.detached',
    ByteRange: [PDFNumber.of(0), placeholder, placeholder, placeholder],
    Contents: PDFHexString.of('0'.repeat(CONTENTS_BYTES * 2)),
    Name: PDFString.of(options.name),
    Reason: PDFString.of(options.reason),
    Location: PDFString.of(options.location),
    M: PDFString.fromDate(options.signedAt),
    Reference: [reference],
  });
  const signatureRef = context.register(signature);

  const page = doc.getPage(0);
  const widget = context.obj({
    Type: 'Annot',
    Subtype: 'Widget',
    FT: 'Sig',
    Rect: [0, 0, 0, 0],
    V: signatureRef,
    T: PDFString.of('Sello SignaTrak'),
    F: 132, // print + locked
    P: page.ref,
  });
  const widgetRef = context.register(widget);
  page.node.set(PDFName.of('Annots'), context.obj([widgetRef]));

  const acroForm = context.obj({ Fields: [widgetRef], SigFlags: 3 });
  doc.catalog.set(PDFName.of('AcroForm'), context.register(acroForm));
  const perms = context.obj({ DocMDP: signatureRef });
  doc.catalog.set(PDFName.of('Perms'), perms);

  return Buffer.from(await doc.save({ useObjectStreams: false }));
}

function locatePlaceholder(bytes: Buffer): {
  byteRange: [number, number, number, number];
  contentsStart: number;
  contentsEnd: number;
} {
  const text = bytes.toString('latin1');
  const contentsMarker = `/Contents <${'0'.repeat(32)}`;
  const contentsStart = text.indexOf(contentsMarker) + '/Contents '.length;
  if (contentsStart < '/Contents '.length) throw new Error('seal placeholder not found');
  const contentsEnd = text.indexOf('>', contentsStart) + 1;
  const length = bytes.length;
  return {
    byteRange: [0, contentsStart, contentsEnd, length - contentsEnd],
    contentsStart,
    contentsEnd,
  };
}

function writeByteRange(bytes: Buffer, range: [number, number, number, number]): Buffer {
  const text = bytes.toString('latin1');
  const pattern = `/ByteRange [ 0 /${BYTE_RANGE_PLACEHOLDER} /${BYTE_RANGE_PLACEHOLDER} /${BYTE_RANGE_PLACEHOLDER} ]`;
  const at = text.indexOf(pattern);
  if (at < 0) throw new Error('seal byte range placeholder not found');
  const actual = `/ByteRange [ ${range.join(' ')} ]`;
  if (actual.length > pattern.length) throw new Error('seal byte range does not fit');
  const out = Buffer.from(bytes);
  out.write(actual.padEnd(pattern.length, ' '), at, 'latin1');
  return out;
}

/** CMS SignedData, detached, with the PAdES B-B signed attributes. */
async function buildCms(content: Uint8Array, signer: SealSigner): Promise<Uint8Array> {
  const certificate = pkijs.Certificate.fromBER(toArrayBuffer(signer.certificate));
  const chain = signer.chain.map((der) => pkijs.Certificate.fromBER(toArrayBuffer(der)));
  const digest = createHash('sha256').update(content).digest();
  const certHash = createHash('sha256').update(signer.certificate).digest();

  // SigningCertificateV2 ::= SEQUENCE { certs SEQUENCE OF ESSCertIDv2 }
  // ESSCertIDv2 ::= SEQUENCE { hashAlgorithm DEFAULT sha256 (omitted), certHash, issuerSerial }
  const issuerSerial = new asn1js.Sequence({
    value: [
      new asn1js.Sequence({
        value: [
          new asn1js.Constructed({
            idBlock: { tagClass: 3, tagNumber: 4 }, // [4] directoryName
            value: [certificate.issuer.toSchema()],
          }),
        ],
      }),
      certificate.serialNumber,
    ],
  });
  const signingCertificateV2 = new asn1js.Sequence({
    value: [
      new asn1js.Sequence({
        value: [
          new asn1js.Sequence({
            value: [new asn1js.OctetString({ valueHex: toArrayBuffer(certHash) }), issuerSerial],
          }),
        ],
      }),
    ],
  });

  const signedAttrs = new pkijs.SignedAndUnsignedAttributes({
    type: 0,
    attributes: [
      new pkijs.Attribute({
        type: OID.contentType,
        values: [new asn1js.ObjectIdentifier({ value: OID.data })],
      }),
      new pkijs.Attribute({
        type: OID.messageDigest,
        values: [new asn1js.OctetString({ valueHex: toArrayBuffer(digest) })],
      }),
      new pkijs.Attribute({ type: OID.signingCertificateV2, values: [signingCertificateV2] }),
    ],
  });

  const toSign = new Uint8Array(signedAttrs.toSchema().toBER());
  toSign[0] = 0x31; // signed over as a SET OF, not the [0] IMPLICIT tag (RFC 5652 §5.4)
  const signature = await signer.sign(toSign);

  const sha256 = new pkijs.AlgorithmIdentifier({
    algorithmId: OID.sha256,
    algorithmParams: new asn1js.Null(),
  });
  const signerInfo = new pkijs.SignerInfo({
    version: 1,
    sid: new pkijs.IssuerAndSerialNumber({
      issuer: certificate.issuer,
      serialNumber: certificate.serialNumber,
    }),
    digestAlgorithm: sha256,
    signedAttrs,
    signatureAlgorithm: new pkijs.AlgorithmIdentifier({
      algorithmId: OID.sha256WithRsa,
      algorithmParams: new asn1js.Null(),
    }),
    signature: new asn1js.OctetString({ valueHex: toArrayBuffer(signature) }),
  });

  const signedData = new pkijs.SignedData({
    version: 1,
    digestAlgorithms: [sha256],
    encapContentInfo: new pkijs.EncapsulatedContentInfo({ eContentType: OID.data }),
    certificates: [certificate, ...chain],
    signerInfos: [signerInfo],
  });
  const contentInfo = new pkijs.ContentInfo({
    contentType: OID.signedData,
    content: signedData.toSchema(true),
  });
  return new Uint8Array(contentInfo.toSchema().toBER());
}

function toArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
}
