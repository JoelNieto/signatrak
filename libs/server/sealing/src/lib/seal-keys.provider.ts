import { Inject, Injectable, Logger } from '@nestjs/common';
import { SERVER_ENV, type ServerEnv } from '@signatrak/server/core';
import {
  certificateFingerprint,
  createSelfIssuedSeal,
  isTestSeal,
  localSealSigner,
  sealCertificateStatus,
  type SealCertificateStatus,
  type SealSigner,
} from '@signatrak/server/pdf';

export interface ActiveSeal {
  signer: SealSigner;
  /** SHA-256 of the DER certificate (CompletedArtifact.sealCertificateFingerprint). */
  fingerprint: string;
  /** AC-06-19: self-issued, so the certificate says "Sello de prueba". */
  testSeal: boolean;
  status: SealCertificateStatus;
}

interface LoadedSeal {
  signer: SealSigner;
  fingerprint: string;
  testSeal: boolean;
}

/**
 * FR-06-023: the platform seal. Reads the PEMs from the environment; outside
 * production, when they are missing, makes a throwaway self-issued seal once
 * per process (its fingerprint changes on every restart).
 */
@Injectable()
export class SealKeys {
  private readonly logger = new Logger(SealKeys.name);
  private loaded?: Promise<LoadedSeal>;
  private loadedTest?: Promise<LoadedSeal>;

  constructor(@Inject(SERVER_ENV) private readonly env: ServerEnv) {}

  async active(now: Date = new Date()): Promise<ActiveSeal> {
    this.loaded ??= this.load();
    const seal = await this.loaded;
    return { ...seal, status: sealCertificateStatus(seal.signer.certificate, now) };
  }

  /**
   * FRD-08 D4: test envelopes are sealed with a separate certificate, never
   * the platform seal, so a test PDF can never pass for a real one.
   */
  async forTestEnvelopes(now: Date = new Date()): Promise<ActiveSeal> {
    this.loadedTest ??= this.loadTest();
    const seal = await this.loadedTest;
    return { ...seal, status: sealCertificateStatus(seal.signer.certificate, now) };
  }

  private async loadTest(): Promise<LoadedSeal> {
    const pem = (value?: string) => (value ?? '').replace(/\\n/g, '\n');
    let pems = {
      certificatePem: pem(this.env.SEAL_TEST_CERTIFICATE_PEM),
      privateKeyPem: pem(this.env.SEAL_TEST_PRIVATE_KEY_PEM),
    };
    if (!pems.certificatePem || !pems.privateKeyPem) pems = await createSelfIssuedSeal();
    const signer = localSealSigner(pems);
    return { signer, fingerprint: certificateFingerprint(signer.certificate), testSeal: true };
  }

  private async load() {
    // Hosting dashboards often store multi-line values with literal "\n".
    const pem = (value?: string) => (value ?? '').replace(/\\n/g, '\n');
    let pems = {
      certificatePem: pem(this.env.SEAL_CERTIFICATE_PEM),
      privateKeyPem: pem(this.env.SEAL_PRIVATE_KEY_PEM),
    };
    if (!pems.certificatePem || !pems.privateKeyPem) {
      if (this.env.NODE_ENV === 'production') throw new Error('seal certificate is not configured');
      this.logger.warn(
        'No SEAL_CERTIFICATE_PEM: using a throwaway self-issued seal (development only)',
      );
      pems = await createSelfIssuedSeal();
    }
    const signer = localSealSigner(pems);
    return {
      signer,
      fingerprint: certificateFingerprint(signer.certificate),
      testSeal: isTestSeal(signer.certificate),
    };
  }
}
