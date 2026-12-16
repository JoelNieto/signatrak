import { BadRequestException, NotFoundException } from '@nestjs/common';
import { describe, expect, it } from 'vitest';
import {
  ApiKeyRejected,
  InsufficientScope,
  RateLimited,
  RuleViolation,
} from '@signatrak/server/core';
import { toProblem } from './problem-details.filter';

describe('problem+json errors (FR-08-062)', () => {
  it('keeps the exception reason as the code, with Spanish detail', () => {
    const p = toProblem(new InsufficientScope('webhooks:manage'), 'req-1');
    expect(p).toMatchObject({
      type: 'about:blank',
      title: 'Forbidden',
      status: 403,
      code: 'insufficientScope',
      requestId: 'req-1',
      params: { scope: 'webhooks:manage' },
    });
    expect(p.detail).toContain('webhooks:manage');
  });

  it('FR-08-063: not found has one code whatever the cause', () => {
    expect(toProblem(new NotFoundException(), null)).toMatchObject({
      status: 404,
      code: 'notFound',
    });
  });

  it('reuses RuleViolation codes and their error.* copy', () => {
    const p = toProblem(new RuleViolation('apiKeyLimit', { max: 25 }), null);
    expect(p).toMatchObject({ status: 422, code: 'apiKeyLimit' });
    expect(p.detail).toContain('25');
  });

  it('turns ValidationPipe messages into errors[] with paths', () => {
    const p = toProblem(
      new BadRequestException({ message: ['name must be a string', 'scopes should not be empty'] }),
      null,
    );
    expect(p.code).toBe('validationFailed');
    expect(p.errors).toEqual([
      { path: 'name', code: 'invalid', message: 'name must be a string' },
      { path: 'scopes', code: 'invalid', message: 'scopes should not be empty' },
    ]);
    const each = toProblem(
      new BadRequestException({ message: ['each value in status must be one of: draft'] }),
      null,
    );
    expect(each.errors?.[0].path).toBe('status');
    const extra = toProblem(
      new BadRequestException({
        message: ['recipients.0.property rol should not exist', 'property foo should not exist'],
      }),
      null,
    );
    expect(extra.errors?.map((e) => e.path)).toEqual(['recipients.0.rol', 'foo']);
  });

  it('401 and 429 carry their codes; anything else is a 500', () => {
    expect(toProblem(new ApiKeyRejected('keySenderInactive'), null).code).toBe('keySenderInactive');
    expect(toProblem(new RateLimited(12), null)).toMatchObject({
      status: 429,
      code: 'rateLimited',
      params: { retryAfter: 12 },
    });
    const crash = toProblem(new Error('boom'), 'r');
    expect(crash).toMatchObject({ status: 500, code: 'internalError' });
    expect(crash.detail).not.toContain('boom');
  });
});
