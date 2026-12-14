import {
  createPrivateKey,
  generateKeyPairSync,
  randomBytes,
  sign,
  webcrypto,
  X509Certificate,
} from 'node:crypto';
import * as asn1js from 'asn1js';
import * as pkijs from 'pkijs';
import type { SealSigner } from './seal';

/** The subject of a self-issued seal says plainly that it is a test seal (AC-06-19). */
export const TEST_SEAL_COMMON_NAME = 'SignaTrak (sello de prueba)';

export interface SealKeyPair {
  certificatePem: string;
  privateKeyPem: string;
}

/**
 * Decisions (FRD-06): until an AATL certificate is bought, the platform seals
 * with a self-issued certificate. RSA 3072, SHA-256, document-signing key usages.
 */
export async function createSelfIssuedSeal(
  options: {
    validDays?: number;
    now?: Date;
  } = {},
): Promise<SealKeyPair> {
  const now = options.now ?? new Date();
  const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 3072 });
  const privateKeyPem = privateKey.export({ type: 'pkcs8', format: 'pem' }).toString();
  const crypto = new pkijs.CryptoEngine({ name: 'node', crypto: webcrypto as unknown as Crypto });

  const certificate = new pkijs.Certificate();
  certificate.version = 2;
  // Positive 16-byte serial (RFC 5280 §4.1.2.2). The first byte is kept in
  // 0x40..0x7f: a leading 0x00 would be non-minimal DER, which OpenSSL rejects
  // with "illegal padding" when the certificate is loaded.
  const serial = randomBytes(16);
  serial[0] = (serial[0] & 0x3f) | 0x40;
  certificate.serialNumber = new asn1js.Integer({ valueHex: toArrayBuffer(serial) });
  for (const name of [certificate.subject, certificate.issuer]) {
    name.typesAndValues.push(
      new pkijs.AttributeTypeAndValue({
        type: '2.5.4.6', // C
        value: new asn1js.PrintableString({ value: 'PA' }),
      }),
      new pkijs.AttributeTypeAndValue({
        type: '2.5.4.10', // O
        value: new asn1js.Utf8String({ value: 'SignaTrak' }),
      }),
      new pkijs.AttributeTypeAndValue({
        type: '2.5.4.3', // CN
        value: new asn1js.Utf8String({ value: TEST_SEAL_COMMON_NAME }),
      }),
    );
  }
  certificate.notBefore.value = new Date(now.getTime() - 60_000);
  certificate.notAfter.value = new Date(
    now.getTime() + (options.validDays ?? 3 * 365) * 86_400_000,
  );

  certificate.extensions = [
    new pkijs.Extension({
      extnID: '2.5.29.19', // basicConstraints: not a CA
      critical: true,
      extnValue: new pkijs.BasicConstraints({ cA: false }).toSchema().toBER(false),
    }),
    new pkijs.Extension({
      extnID: '2.5.29.15', // keyUsage: digitalSignature, nonRepudiation
      critical: true,
      extnValue: new asn1js.BitString({
        valueHex: new Uint8Array([0xc0]).buffer,
        unusedBits: 6,
      }).toBER(false),
    }),
    new pkijs.Extension({
      extnID: '2.5.29.37', // extKeyUsage: Adobe document signing, Microsoft document signing
      extnValue: new pkijs.ExtKeyUsage({
        keyPurposes: ['1.2.840.113583.1.1.5', '1.3.6.1.4.1.311.10.3.12'],
      })
        .toSchema()
        .toBER(false),
    }),
  ];

  const spki = publicKey.export({ type: 'spki', format: 'der' });
  certificate.subjectPublicKeyInfo.fromSchema(asn1js.fromBER(toArrayBuffer(spki)).result);
  const signingKey = await webcrypto.subtle.importKey(
    'pkcs8',
    privateKey.export({ type: 'pkcs8', format: 'der' }),
    { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  await certificate.sign(signingKey as unknown as CryptoKey, 'SHA-256', crypto);

  const der = Buffer.from(certificate.toSchema(true).toBER(false));
  return { certificatePem: toPem(der, 'CERTIFICATE'), privateKeyPem };
}

/** A seal signer over a key held by this process (FR-06-023: self-issued phase). */
export function localSealSigner(keys: SealKeyPair): SealSigner {
  const key = createPrivateKey(keys.privateKeyPem);
  const certificate = new X509Certificate(keys.certificatePem);
  return {
    certificate: new Uint8Array(certificate.raw),
    chain: [],
    sign: async (data) => new Uint8Array(sign('sha256', data, key)),
  };
}

/** Whether a certificate is the self-issued test seal (AC-06-19). */
export function isTestSeal(certificateDer: Uint8Array): boolean {
  const cert = new X509Certificate(Buffer.from(certificateDer));
  return cert.subject.includes(TEST_SEAL_COMMON_NAME) && cert.subject === cert.issuer;
}

function toPem(der: Buffer, label: string): string {
  const body = der.toString('base64').replace(/.{64}/g, '$&\n');
  return `-----BEGIN ${label}-----\n${body}${body.endsWith('\n') ? '' : '\n'}-----END ${label}-----\n`;
}

function toArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
}
