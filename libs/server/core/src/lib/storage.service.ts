import { Inject, Injectable } from '@nestjs/common';
import {
  CopyObjectCommand,
  DeleteObjectsCommand,
  GetObjectCommand,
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

export function isKeyInOrganization(key: string, organizationId: string): boolean {
  return key.startsWith(`${organizationId}/`);
}
