import { Inject, Injectable } from '@nestjs/common';
import {
  CopyObjectCommand,
  DeleteObjectsCommand,
  GetObjectCommand,
  HeadObjectCommand,
  NoSuchKey,
  NotFound,
  PutObjectCommand,
  S3Client,
} from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import type { ServerEnv } from './config';
import { SERVER_ENV } from './tokens';

/**
 * Object storage for documents (FR-03-002). Files are never served directly:
 * only through short-lived presigned URLs (XR-06). Storage keys always start
 * with the organization id so a key can be checked against the actor's tenant.
 */
@Injectable()
export class StorageService {
  private readonly client: S3Client;

  constructor(@Inject(SERVER_ENV) private readonly env: ServerEnv) {
    this.client = new S3Client({
      region: env.S3_REGION,
      endpoint: env.S3_ENDPOINT,
      forcePathStyle: env.S3_FORCE_PATH_STYLE,
      // Presigned uploads are signed before the browser has the file. The SDK's
      // default checksum would sign the CRC32 of an empty body, and S3 then
      // refuses the real upload with BadDigest.
      requestChecksumCalculation: 'WHEN_REQUIRED',
      credentials:
        env.S3_ACCESS_KEY_ID && env.S3_SECRET_ACCESS_KEY
          ? { accessKeyId: env.S3_ACCESS_KEY_ID, secretAccessKey: env.S3_SECRET_ACCESS_KEY }
          : undefined,
    });
  }

  presignUpload(key: string, contentType: string, contentLength: number): Promise<string> {
    return getSignedUrl(
      this.client,
      new PutObjectCommand({
        Bucket: this.env.S3_BUCKET,
        Key: key,
        ContentType: contentType,
        ContentLength: contentLength,
        ServerSideEncryption: 'AES256',
      }),
      { expiresIn: this.env.PRESIGNED_URL_TTL_SECONDS },
    );
  }

  presignDownload(key: string, downloadName?: string): Promise<string> {
    return getSignedUrl(
      this.client,
      new GetObjectCommand({
        Bucket: this.env.S3_BUCKET,
        Key: key,
        ResponseContentDisposition: downloadName
          ? `attachment; filename*=UTF-8''${encodeURIComponent(downloadName)}`
          : undefined,
      }),
      { expiresIn: this.env.PRESIGNED_URL_TTL_SECONDS },
    );
  }

  /** The object's bytes, or null when it does not exist. */
  async getObject(key: string): Promise<Uint8Array | null> {
    try {
      const res = await this.client.send(
        new GetObjectCommand({ Bucket: this.env.S3_BUCKET, Key: key }),
      );
      return res.Body ? await res.Body.transformToByteArray() : null;
    } catch (error) {
      if (error instanceof NoSuchKey || error instanceof NotFound) return null;
      throw error;
    }
  }

  async putObject(key: string, bytes: Uint8Array, contentType: string): Promise<void> {
    await this.client.send(
      new PutObjectCommand({
        Bucket: this.env.S3_BUCKET,
        Key: key,
        Body: bytes,
        ContentType: contentType,
        ServerSideEncryption: 'AES256',
      }),
    );
  }

  async exists(key: string): Promise<boolean> {
    try {
      await this.client.send(new HeadObjectCommand({ Bucket: this.env.S3_BUCKET, Key: key }));
      return true;
    } catch (error) {
      if (error instanceof NotFound || (error as { name?: string }).name === 'NotFound')
        return false;
      throw error;
    }
  }

  copyObject(sourceKey: string, targetKey: string): Promise<unknown> {
    return this.client.send(
      new CopyObjectCommand({
        Bucket: this.env.S3_BUCKET,
        CopySource: `${this.env.S3_BUCKET}/${encodeURIComponent(sourceKey).replace(/%2F/g, '/')}`,
        Key: targetKey,
        ServerSideEncryption: 'AES256',
      }),
    );
  }

  /** Deletes objects in batches of 1,000 (the S3 maximum per request). */
  async deleteObjects(keys: readonly string[]): Promise<void> {
    for (let i = 0; i < keys.length; i += 1000) {
      await this.client.send(
        new DeleteObjectsCommand({
          Bucket: this.env.S3_BUCKET,
          Delete: { Objects: keys.slice(i, i + 1000).map((Key) => ({ Key })), Quiet: true },
        }),
      );
    }
  }
}

export function uploadKey(organizationId: string, uploadId: string): string {
  return `${organizationId}/uploads/${uploadId}.pdf`;
}

/** Where a processed document lives. Written once and never overwritten (see SendService). */
export function documentKey(organizationId: string, documentId: string): string {
  return `${organizationId}/documents/${documentId}.pdf`;
}

/** Rendered editor image of a document page (FR-03-003), cached after the first request. */
export function pageImageKey(organizationId: string, documentId: string, page: number): string {
  return `${organizationId}/pages/${documentId}/${page}.png`;
}

export function isKeyInOrganization(key: string, organizationId: string): boolean {
  return key.startsWith(`${organizationId}/`);
}

/** An adopted signature or initials image, stored with its envelope (BR-04-08). */
export function signatureImageKey(
  organizationId: string,
  envelopeId: string,
  adoptedSignatureId: string,
): string {
  return `${organizationId}/signatures/${envelopeId}/${adoptedSignatureId}.png`;
}

/**
 * FR-01-051: a member's saved signature or initials. It belongs to the person,
 * not to an organization, so the key has no organization prefix;
 * only that member's own services build or read it.
 */
export function savedSignatureKey(userId: string, imageId: string): string {
  return `users/${userId}/signatures/${imageId}.png`;
}

/** A signature remembered for a signer by email: the person's too, and no email in the key. */
export function rememberedSignatureKey(imageId: string): string {
  return `signers/signatures/${imageId}.png`;
}

/** FRD-06: the sealed PDF (documents + certificate pages), written once by the sealing job. */
export function sealedPdfKey(organizationId: string, envelopeId: string): string {
  return `${organizationId}/sealed/${envelopeId}/sobre-sellado.pdf`;
}

/** FR-06-034: the standalone, unsealed copy of the certificate pages. */
export function certificateKey(organizationId: string, envelopeId: string): string {
  return `${organizationId}/sealed/${envelopeId}/certificado.pdf`;
}

/** FR-03-058: both files as a ZIP, built on first download. */
export function sealedZipKey(organizationId: string, envelopeId: string): string {
  return `${organizationId}/sealed/${envelopeId}/sobre-y-certificado.zip`;
}
