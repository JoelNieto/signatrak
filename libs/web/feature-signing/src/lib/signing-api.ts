import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import { firstValueFrom, type Observable } from 'rxjs';
import type { FieldStyle } from '@signatrak/shared/domain';

/*
 * The signer ceremony talks to the token-scoped REST API with HttpClient only
 * (tech-stack.md: no dashboard data layer on the signer page). The session is
 * an HttpOnly cookie scoped to /v1/signing/{token}; the page never sees it.
 * Types mirror apps/api-rest/openapi.json ("signing" tag).
 */

export type LinkProblem = 'invalid' | 'replaced' | 'voided' | 'expired' | 'declined' | 'signed';

export type LinkSummary =
  | {
      state: 'ready';
      senderName: string;
      organizationName: string;
      /** FR-02-030, FR-02-031: the organization's logo and colour for the header. */
      branding?: { colour: string | null; logoUrl: string | null };
      envelopeTitle: string;
      channel: 'email' | 'sms';
      destination: string;
      verified: boolean;
      lockedForSeconds: number;
    }
  | { state: 'unavailable'; problem: LinkProblem; params: Record<string, string | boolean> };

export interface CodeSent {
  channel: 'email' | 'sms';
  destination: string;
  resendInSeconds: number;
}

export type FieldType =
  'signature' | 'initials' | 'name' | 'date_signed' | 'text' | 'checkbox' | 'dropdown';
export type SignatureKind = 'signature' | 'initials';
export type SignatureMethod = 'draw' | 'type' | 'upload';

export interface SignerField {
  id: string;
  documentId: string;
  type: FieldType;
  page: number;
  x: number;
  y: number;
  width: number;
  height: number;
  required: boolean;
  label: string | null;
  placeholder: string | null;
  maxLength: number | null;
  /** FRD-09: how its value looks; empty is the default style. */
  style?: FieldStyle | null;
  /** Lista: what the signer picks from (FR-04-034). */
  options: string[] | null;
  value: string | null;
  filled: boolean;
  adoptedSignatureId: string | null;
}

export interface AdoptedSignature {
  id: string;
  kind: SignatureKind;
  method: SignatureMethod;
  font: string | null;
  typedText: string | null;
  imageUrl: string;
}

/** FR-04-033: an image saved in the member's profile or remembered for the signer's email. */
export interface SavedSignature {
  imageUrl: string;
}

/**
 * FR-05-056: a value the sender filled, printed on the page as text. Not a
 * field: it cannot be selected or changed and does not count toward progress.
 */
export interface SenderValue {
  documentId: string;
  page: number;
  x: number;
  y: number;
  width: number;
  height: number;
  label: string;
  /** As the sealed PDF prints it: dd/mm/aaaa, es-PA separators. */
  text: string;
  multiline: boolean;
  style?: FieldStyle | null;
}

/**
 * FR-04-025: a field completed by a signer who already finished, as it will
 * print. Not a field: it cannot be selected or changed and does not count
 * toward progress.
 */
export interface CompletedField {
  documentId: string;
  page: number;
  x: number;
  y: number;
  width: number;
  height: number;
  kind: 'text' | 'check' | 'image';
  style?: FieldStyle | null;
  text: string | null;
  imageUrl: string | null;
  signerName: string;
}

export interface SignerProgress {
  order: string[];
  total: number;
  completed: number;
  next: string | null;
  canFinish: boolean;
}

export interface SignerEnvelope {
  title: string;
  message: string | null;
  senderName: string;
  organizationName: string;
  signer: { name: string; email: string; defaultInitials: string };
  consented: boolean;
  documents: {
    id: string;
    name: string;
    order: number;
    pages: { width: number; height: number }[];
  }[];
  fields: SignerField[];
  senderValues: SenderValue[];
  /** Older servers may leave it out. */
  completedFields?: CompletedField[];
  signatures: { signature: AdoptedSignature | null; initials: AdoptedSignature | null };
  /** FR-04-033. Older servers may leave it out. */
  savedSignatures?: { signature: SavedSignature | null; initials: SavedSignature | null };
  /** The signer verified by email, so a signature can be remembered for it. */
  canRemember?: boolean;
  progress: SignerProgress;
  preview: { name: string; dateSigned: string };
}

export interface FieldChange {
  field: SignerField;
  progress: SignerProgress;
}

/** FR-07-031: the completed copy page, opened from the completed email for 30 days. */
export type CompletedCopy =
  | { state: 'sealing' }
  | { state: 'closed'; openUntil: string }
  | {
      state: 'ready';
      envelopeTitle: string;
      organizationName: string;
      senderName: string;
      branding: { colour: string | null; logoUrl: string | null };
      sealedOn: string;
      openUntil: string;
      verificationCode: string;
      documents: { name: string; pageCount: number | null }[];
      signers: { name: string; signedOn: string | null }[];
    };

export type ReadyCopy = Extract<CompletedCopy, { state: 'ready' }>;
export type CopyPart = 'documents' | 'certificate';

export interface FinishResult {
  envelopeCompleted: boolean;
  sealed: boolean;
}

/** A refused request: `reason` is the API's stable code (FRD-04 "API surface"). */
export class SigningApiError extends Error {
  constructor(
    readonly status: number,
    readonly reason: string,
    readonly params: Record<string, unknown> = {},
  ) {
    super(reason);
  }

  /** The link stopped working mid-ceremony (BR-04-13): show the matching page. */
  get linkProblem(): LinkProblem | null {
    return this.reason.startsWith('link.') ? (this.reason.slice(5) as LinkProblem) : null;
  }
}

function toApiError(error: unknown): SigningApiError {
  if (error instanceof HttpErrorResponse) {
    const body = (error.error ?? {}) as { reason?: string; params?: Record<string, unknown> };
    if (error.status === 0) return new SigningApiError(0, 'network');
    return new SigningApiError(error.status, body.reason ?? 'unknown', body.params ?? {});
  }
  return new SigningApiError(0, 'unknown');
}

@Injectable()
export class SigningApi {
  private readonly http = inject(HttpClient);
  private token = '';

  /** The link token from the URL; every call below is scoped to it. */
  use(token: string): void {
    this.token = token;
  }

  private get base(): string {
    return `/v1/signing/${encodeURIComponent(this.token)}`;
  }

  private async call<T>(request: Observable<T>): Promise<T> {
    try {
      return await firstValueFrom(request);
    } catch (error) {
      throw toApiError(error);
    }
  }

  summary(): Promise<LinkSummary> {
    return this.call(this.http.get<LinkSummary>(this.base));
  }

  sendCode(): Promise<CodeSent> {
    return this.call(this.http.post<CodeSent>(`${this.base}/code`, {}));
  }

  verify(code: string): Promise<{ verified: true }> {
    return this.call(this.http.post<{ verified: true }>(`${this.base}/verify`, { code }));
  }

  consent(): Promise<{ consented: true }> {
    return this.call(this.http.post<{ consented: true }>(`${this.base}/consent`, {}));
  }

  envelope(): Promise<SignerEnvelope> {
    return this.call(this.http.get<SignerEnvelope>(`${this.base}/envelope`));
  }

  adoptSignature(
    kind: SignatureKind,
    body: {
      method: SignatureMethod;
      image: string;
      font?: string;
      typedText?: string;
      remember?: boolean;
    },
  ): Promise<AdoptedSignature> {
    return this.call(this.http.put<AdoptedSignature>(`${this.base}/signatures/${kind}`, body));
  }

  /** FR-04-033. */
  adoptSaved(kind: SignatureKind): Promise<AdoptedSignature> {
    return this.call(this.http.post<AdoptedSignature>(`${this.base}/signatures/${kind}/saved`, {}));
  }

  forgetSaved(kind: SignatureKind): Promise<void> {
    return this.call(this.http.delete<void>(`${this.base}/signatures/${kind}/saved`));
  }

  fillField(fieldId: string, value?: string): Promise<FieldChange> {
    return this.call(
      this.http.put<FieldChange>(`${this.base}/fields/${encodeURIComponent(fieldId)}`, { value }),
    );
  }

  clearField(fieldId: string): Promise<FieldChange> {
    return this.call(
      this.http.delete<FieldChange>(`${this.base}/fields/${encodeURIComponent(fieldId)}`),
    );
  }

  finish(): Promise<FinishResult> {
    return this.call(this.http.post<FinishResult>(`${this.base}/finish`, {}));
  }

  decline(reason: string): Promise<{ declined: true }> {
    return this.call(this.http.post<{ declined: true }>(`${this.base}/decline`, { reason }));
  }

  /** Same-origin URLs: the browser sends the session cookie and follows the redirect. */
  pageUrl(documentId: string, page: number): string {
    return `${this.base}/documents/${encodeURIComponent(documentId)}/pages/${page}`;
  }

  originalUrl(documentId: string): string {
    return `${this.base}/documents/${encodeURIComponent(documentId)}/original`;
  }

  downloadUrl(): string {
    return `${this.base}/download`;
  }

  /** FR-07-031: no session needed; the link is the credential for 30 days after sealing. */
  completedCopy(): Promise<CompletedCopy> {
    return this.call(this.http.get<CompletedCopy>(`${this.base}/completed-copy`));
  }

  copyPartUrl(part: CopyPart): string {
    return `${this.base}/completed-copy/${part}`;
  }
}
