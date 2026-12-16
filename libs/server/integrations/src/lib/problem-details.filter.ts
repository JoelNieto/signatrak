import { ArgumentsHost, Catch, ExceptionFilter, HttpException, Logger } from '@nestjs/common';
import { isMessageKey, translate, type MessageParams } from '@signatrak/shared/i18n';
import type { Actor } from '@signatrak/server/core';

/** Codes for HTTP statuses whose exception carries no `reason` of its own. */
const STATUS_CODES: Record<number, string> = {
  400: 'badRequest',
  401: 'invalidApiKey',
  403: 'forbidden',
  404: 'notFound',
  405: 'methodNotAllowed',
  409: 'conflict',
  413: 'payloadTooLarge',
  422: 'unprocessable',
  429: 'rateLimited',
};

const TITLES: Record<number, string> = {
  400: 'Bad Request',
  401: 'Unauthorized',
  403: 'Forbidden',
  404: 'Not Found',
  405: 'Method Not Allowed',
  409: 'Conflict',
  413: 'Payload Too Large',
  422: 'Unprocessable Content',
  429: 'Too Many Requests',
  500: 'Internal Server Error',
};

export interface ProblemDetails {
  type: string;
  title: string;
  status: number;
  code: string;
  detail: string;
  requestId: string | null;
  params?: Record<string, unknown>;
  errors?: { path: string; code: string; message: string }[];
}

interface ErrorBody {
  reason?: string;
  params?: Record<string, unknown>;
  message?: string | string[];
}

/**
 * FR-08-062: the Spanish `detail` for a code. API wording (`api.error.<code>`)
 * wins over the app's (`error.<code>`), which is written for the screens.
 */
export function problemDetail(code: string, params: Record<string, unknown> = {}): string {
  const p = Object.fromEntries(
    Object.entries(params).filter(([, v]) => typeof v === 'string' || typeof v === 'number'),
  ) as MessageParams;
  for (const key of [`api.error.${code}`, `error.${code}`]) {
    if (isMessageKey(key)) return translate(key, p);
  }
  return translate('api.error.generic');
}

/** FR-08-062: any exception as `application/problem+json` (RFC 9457). */
export function toProblem(exception: unknown, requestId: string | null): ProblemDetails {
  const status = exception instanceof HttpException ? exception.getStatus() : 500;
  const body = (exception instanceof HttpException ? exception.getResponse() : {}) as
    ErrorBody | string;
  const reason = typeof body === 'object' ? body.reason : undefined;
  const params = (typeof body === 'object' && body.params) || {};
  const validation =
    status === 400 && typeof body === 'object' && Array.isArray(body.message) ? body.message : null;
  const code = validation
    ? 'validationFailed'
    : (reason ?? STATUS_CODES[status] ?? (status >= 500 ? 'internalError' : 'badRequest'));
  const problem: ProblemDetails = {
    type: 'about:blank',
    title: TITLES[status] ?? (status >= 500 ? TITLES[500] : 'Error'),
    status,
    code,
    detail: problemDetail(code, params),
    requestId,
  };
  if (Object.keys(params).length > 0) problem.params = params;
  if (validation) {
    // class-validator messages start with the property path: "recipients.0.email must be…",
    // or "each value in status must be…" for array items.
    problem.errors = validation.map((message) => ({
      path: validationPath(message),
      code: 'invalid',
      message,
    }));
  }
  return problem;
}

/**
 * The property path of a class-validator message: "recipients.0.email must be…",
 * "each value in status must be…", or "recipients.0.property rol should not exist".
 */
function validationPath(message: string): string {
  const unknown = /^(?:(\S+)\.)?property (\S+) should not exist/u.exec(message);
  if (unknown) return unknown[1] ? `${unknown[1]}.${unknown[2]}` : unknown[2];
  const each = /^each value in (\S+)/u.exec(message);
  if (each) return each[1];
  return message.split(' ')[0] ?? '';
}

interface HttpRequest {
  method: string;
  originalUrl?: string;
  url: string;
  requestId?: string;
  actor?: Actor;
}

interface HttpResponse {
  headersSent: boolean;
  status(code: number): HttpResponse;
  setHeader(name: string, value: string): unknown;
  end(body: string): unknown;
}

/** FR-08-062, FR-08-066: put on every public API controller. */
@Catch()
export class ProblemDetailsFilter implements ExceptionFilter {
  private readonly logger = new Logger('PublicApi');

  catch(exception: unknown, host: ArgumentsHost): void {
    const req = host.switchToHttp().getRequest<HttpRequest>();
    const res = host.switchToHttp().getResponse<HttpResponse>();
    const problem = toProblem(exception, req.requestId ?? null);
    const keyId = req.actor?.kind === 'api' ? req.actor.apiKeyId : '-';
    const line = `${req.method} ${req.originalUrl ?? req.url} ${problem.status} ${problem.code} request=${problem.requestId ?? '-'} key=${keyId}`;
    if (problem.status >= 500) this.logger.error(`${line} ${String(exception)}`);
    else this.logger.log(line);
    if (res.headersSent) return;
    res.status(problem.status);
    res.setHeader('Content-Type', 'application/problem+json; charset=utf-8');
    res.end(JSON.stringify(problem));
  }
}
