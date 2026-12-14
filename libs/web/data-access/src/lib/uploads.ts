import { inject, Injectable } from '@angular/core';
import { DATA_ACCESS_CONFIG } from './config';
import { RestError } from './errors';
import { SessionState } from './session-state';

export interface RegisteredDocument {
  document: { id: string; name: string; pageCount: number };
  /** FR-03-004: non-blocking notices, keys under `upload.*`. */
  warnings: 'hasSignatures'[];
}

export const PDF_MIME = 'application/pdf';

/**
 * FR-03-002: PDFs go straight to object storage through a presigned URL, then
 * the API registers and processes them. Uses the REST API (file transfer).
 */
@Injectable({ providedIn: 'root' })
export class DocumentUploads {
  private readonly config = inject(DATA_ACCESS_CONFIG);
  private readonly session = inject(SessionState);

  async upload(envelopeId: string, file: File): Promise<RegisteredDocument> {
    const ticket = await this.post<{ uploadId: string; url: string }>('/uploads', {
      fileName: file.name,
      contentType: PDF_MIME,
      sizeBytes: file.size,
    });
    const put = await fetch(ticket.url, {
      method: 'PUT',
      headers: { 'content-type': PDF_MIME, 'x-amz-server-side-encryption': 'AES256' },
      body: file,
    });
    if (!put.ok) throw new RestError(put.status, {});
    return this.post<RegisteredDocument>(`/envelopes/${envelopeId}/documents`, {
      uploadId: ticket.uploadId,
      name: file.name,
    });
  }

  private async post<T>(path: string, body: unknown): Promise<T> {
    const res = await fetch(`${this.config.restUrl}${path}`, {
      method: 'POST',
      credentials: 'include',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    });
    const json = await res.json().catch(() => ({}));
    if (res.status === 401) this.session.expired(); // AC-01-11
    if (!res.ok) throw new RestError(res.status, json);
    return json as T;
  }
}
