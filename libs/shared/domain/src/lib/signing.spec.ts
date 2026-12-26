import { describe, expect, it } from 'vitest';
import { LIMITS } from './limits';
import {
  afterWrongCode,
  codeRequestBlock,
  defaultInitials,
  detectSignatureImageType,
  formatSigningDate,
  isFieldComplete,
  isLockedOut,
  isSignerSessionActive,
  isValidDeclineReason,
  maskEmail,
  maskPhone,
  normalizeVerificationCode,
  signerProgress,
  signingLinkProblem,
  validateFieldValue,
  checkSignatureInput,
  validateSignatureImage,
  type SignerField,
  type SigningLinkInput,
} from './signing';

const NOW = new Date('2026-12-13T15:00:00Z');
const min = (n: number) => n * 60_000;

describe('signing link (FR-04-001, FR-04-003)', () => {
  const ok: SigningLinkInput = {
    envelopeStatus: 'sent',
    expiresAt: new Date('2027-01-01T00:00:00Z'),
    recipientType: 'signer',
    recipientStatus: 'sent',
    currentVersion: true,
  };

  it('FR-04-001: works while the turn has started and the envelope is Enviado or Visto', () => {
    expect(signingLinkProblem(ok, NOW)).toBeNull();
    expect(
      signingLinkProblem({ ...ok, envelopeStatus: 'viewed', recipientStatus: 'viewed' }, NOW),
    ).toBeNull();
  });

  it('FR-04-001: a signer whose turn has not started has no working link', () => {
    expect(signingLinkProblem({ ...ok, recipientStatus: 'pending' }, NOW)).toBe('invalid');
  });

  it('FR-04-003 / AC-04-12: a link replaced by a correction says so', () => {
    expect(signingLinkProblem({ ...ok, currentVersion: false }, NOW)).toBe('replaced');
  });

  it('FR-04-003: anulado, rechazado and vencido each say why', () => {
    expect(
      signingLinkProblem({ ...ok, envelopeStatus: 'voided', currentVersion: false }, NOW),
    ).toBe('voided');
    expect(signingLinkProblem({ ...ok, envelopeStatus: 'declined' }, NOW)).toBe('declined');
    expect(signingLinkProblem({ ...ok, envelopeStatus: 'expired' }, NOW)).toBe('expired');
  });

  it('BR-04-13: an envelope past its expiry counts as expired before the job runs', () => {
    expect(signingLinkProblem({ ...ok, expiresAt: new Date(NOW.getTime() - 1) }, NOW)).toBe(
      'expired',
    );
  });

  it('FR-04-003: a signer who already signed is told so, even once the envelope is complete', () => {
    expect(
      signingLinkProblem({ ...ok, envelopeStatus: 'completed', recipientStatus: 'signed' }, NOW),
    ).toBe('signed');
  });

  it('CC recipients never sign', () => {
    expect(signingLinkProblem({ ...ok, recipientType: 'cc' }, NOW)).toBe('invalid');
  });
});

describe('one-time codes (BR-04-01..03)', () => {
  it('BR-04-01 / FR-04-013: six digits, pasted with spaces or dashes', () => {
    expect(normalizeVerificationCode('123456')).toBe('123456');
    expect(normalizeVerificationCode(' 123 456 ')).toBe('123456');
    expect(normalizeVerificationCode('123-456')).toBe('123456');
    expect(normalizeVerificationCode('12345')).toBeNull();
    expect(normalizeVerificationCode('12345a')).toBeNull();
  });

  it('BR-04-02: a new code only after 60 seconds', () => {
    const block = codeRequestBlock([new Date(NOW.getTime() - 20_000)], null, NOW);
    expect(block).toEqual({ reason: 'codeTooSoon', retryAfterMs: 40_000 });
    expect(codeRequestBlock([new Date(NOW.getTime() - 60_000)], null, NOW)).toBeNull();
  });

  it('BR-04-02: at most 5 codes per hour', () => {
    const sent = [50, 40, 30, 20, 10].map((m) => new Date(NOW.getTime() - min(m)));
    expect(codeRequestBlock(sent, null, NOW)).toEqual({
      reason: 'codeHourlyLimit',
      retryAfterMs: min(10),
    });
    // Codes older than an hour no longer count.
    const older = [70, 40, 30, 20, 10].map((m) => new Date(NOW.getTime() - min(m)));
    expect(codeRequestBlock(older, null, NOW)).toBeNull();
  });

  it('BR-04-03: no code while locked out', () => {
    const until = new Date(NOW.getTime() + min(5));
    expect(codeRequestBlock([], until, NOW)).toEqual({ reason: 'locked', retryAfterMs: min(5) });
    expect(isLockedOut(until, NOW)).toBe(true);
    expect(isLockedOut(new Date(NOW.getTime() - 1), NOW)).toBe(false);
  });

  it('BR-04-03 / AC-04-03: the 5th wrong code locks verification for 15 minutes', () => {
    let failures = 0;
    const remaining: number[] = [];
    for (let i = 0; i < 4; i++) {
      const outcome = afterWrongCode(failures, NOW);
      expect(outcome.lockedUntil).toBeNull();
      failures = outcome.failures;
      remaining.push(outcome.remaining);
    }
    expect(remaining).toEqual([4, 3, 2, 1]);
    const fifth = afterWrongCode(failures, NOW);
    expect(fifth.lockedUntil).toEqual(new Date(NOW.getTime() + LIMITS.verificationLockoutMs));
    expect(fifth.remaining).toBe(0);
    expect(fifth.failures).toBe(0);
  });
});

describe('signer session (FR-04-011)', () => {
  it('ends after 30 minutes without activity', () => {
    const session = { lastActivityAt: new Date(NOW.getTime() - min(29)), endedAt: null };
    expect(isSignerSessionActive(session, NOW)).toBe(true);
    expect(
      isSignerSessionActive({ ...session, lastActivityAt: new Date(NOW.getTime() - min(30)) }, NOW),
    ).toBe(false);
    expect(isSignerSessionActive({ ...session, endedAt: NOW }, NOW)).toBe(false);
  });
});

describe('pre-verification summary (FR-04-002)', () => {
  it('masks the destination of the code', () => {
    expect(maskEmail('maria.perez@ejemplo.com')).toBe('ma•••@ejemplo.com');
    expect(maskEmail('jo@ejemplo.com')).toBe('j•••@ejemplo.com');
    expect(maskPhone('+50761234567')).toBe('+507 ••••-4567');
    expect(maskPhone('+14155550123')).toBe('+••••-0123');
  });
});

describe('adopted signature (FR-04-031, BR-04-08)', () => {
  it('FR-04-031: typed initials default to the first letters of the name', () => {
    expect(defaultInitials('María José Pérez')).toBe('MJP');
    expect(defaultInitials('  ana   de la Rosa ')).toBe('ADL');
    expect(defaultInitials('Ñandú')).toBe('Ñ');
  });

  it('BR-04-08: PNG or JPG by content, at most 2 MB, never empty', () => {
    const png = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0]);
    const jpg = Uint8Array.from([0xff, 0xd8, 0xff, 0xe0]);
    const gif = new TextEncoder().encode('GIF89a');
    expect(detectSignatureImageType(png)).toBe('png');
    expect(detectSignatureImageType(jpg)).toBe('jpeg');
    expect(validateSignatureImage(gif)).toBe('signatureInvalidType');
    expect(validateSignatureImage(new Uint8Array())).toBe('signatureEmpty');
    const big = new Uint8Array(LIMITS.maxSignatureImageBytes + 1);
    big.set(png);
    expect(validateSignatureImage(big)).toBe('signatureTooLarge');
    expect(validateSignatureImage(png)).toBeNull();
  });

  it('FR-04-030, FR-01-051: a typed signature needs one of the fonts and 1 to 100 characters', () => {
    const image = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0]);
    const typed = { method: 'type' as const, image, font: 'caveat', typedText: ' Ana ' };
    expect(checkSignatureInput(typed)).toEqual({ issue: null, font: 'caveat', typedText: 'Ana' });
    expect(checkSignatureInput({ ...typed, font: 'arial' }).issue).toBe('invalidSignatureFont');
    expect(checkSignatureInput({ ...typed, typedText: ' ' }).issue).toBe('invalidTypedSignature');
    expect(checkSignatureInput({ ...typed, typedText: 'a'.repeat(101) }).issue).toBe(
      'invalidTypedSignature',
    );
    // Drawn and uploaded signatures keep no text or font.
    expect(checkSignatureInput({ ...typed, method: 'draw' })).toEqual({
      issue: null,
      font: null,
      typedText: null,
    });
    expect(checkSignatureInput({ ...typed, image: new Uint8Array() }).issue).toBe('signatureEmpty');
  });
});

describe('fields (FR-04-023, FR-04-034, BR-04-09)', () => {
  const field = (over: Partial<SignerField> & { id: string }): SignerField => ({
    type: 'signature',
    required: true,
    documentOrder: 0,
    page: 1,
    x: 0,
    y: 0,
    value: null,
    filledAt: null,
    ...over,
  });

  it('FR-04-023: required fields first, each in reading order; auto-filled fields are not counted', () => {
    const progress = signerProgress([
      field({ id: 'opt', type: 'text', required: false, page: 1, y: 10 }),
      field({ id: 'p2', page: 2, y: 10 }),
      field({ id: 'p1-low', page: 1, y: 500 }),
      field({ id: 'p1-top', page: 1, y: 100 }),
      field({ id: 'doc2', documentOrder: 1, page: 1, y: 0 }),
      field({ id: 'name', type: 'name' }),
      field({ id: 'date', type: 'date_signed' }),
    ]);
    expect(progress.order).toEqual(['p1-top', 'p1-low', 'p2', 'doc2', 'opt']);
    expect(progress.total).toBe(5);
    expect(progress.next).toBe('p1-top');
  });

  it('AC-04-06: "Finalizar firma" stays unavailable while a required field is empty', () => {
    const signed = new Date();
    const fields = [
      field({ id: 'a', filledAt: signed }),
      field({ id: 'b' }),
      field({ id: 'c', type: 'text', required: false }),
    ];
    const progress = signerProgress(fields);
    expect(progress.canFinish).toBe(false);
    expect(progress.next).toBe('b');
    expect(progress.completed).toBe(1);

    const done = signerProgress([fields[0], { ...fields[1], filledAt: signed }, fields[2]]);
    expect(done.canFinish).toBe(true);
    // The optional field is still offered by "Siguiente".
    expect(done.next).toBe('c');
  });

  it('BR-04-09: a required Casilla counts only when ticked', () => {
    expect(isFieldComplete({ type: 'checkbox', value: 'false', filledAt: new Date() })).toBe(false);
    expect(isFieldComplete({ type: 'checkbox', value: 'true', filledAt: new Date() })).toBe(true);
    expect(isFieldComplete({ type: 'text', value: '  ', filledAt: new Date() })).toBe(false);
  });

  it('BR-04-09: Texto respects its max length; Casilla takes true or false', () => {
    expect(validateFieldValue({ type: 'text', maxLength: 5 }, 'abcde')).toBeNull();
    expect(validateFieldValue({ type: 'text', maxLength: 5 }, 'abcdef')).toBe('textTooLong');
    expect(validateFieldValue({ type: 'text' }, 'x'.repeat(501))).toBe('textTooLong');
    expect(validateFieldValue({ type: 'checkbox' }, 'true')).toBeNull();
    expect(validateFieldValue({ type: 'checkbox' }, 'yes')).toBe('invalidCheckboxValue');
  });

  it('BR-04-09, AC-04-16: a Lista takes one of its options and counts once chosen', () => {
    const lista = { type: 'dropdown' as const, options: ['Tiempo completo', 'Medio tiempo'] };
    expect(validateFieldValue(lista, 'Medio tiempo')).toBeNull();
    expect(validateFieldValue(lista, 'Por horas')).toBe('notAnOption');
    expect(validateFieldValue(lista, '')).toBe('notAnOption');
    expect(validateFieldValue({ type: 'dropdown' }, 'x')).toBe('notAnOption');
    expect(isFieldComplete({ type: 'dropdown', value: null, filledAt: null })).toBe(false);
    expect(isFieldComplete({ type: 'dropdown', value: 'Medio tiempo', filledAt: new Date() })).toBe(
      true,
    );
  });

  it('FR-04-034: Nombre, Fecha de firma, Firma and Iniciales take no typed value', () => {
    for (const type of ['name', 'date_signed', 'signature', 'initials'] as const) {
      expect(validateFieldValue({ type }, 'x')).toBe('fieldNotFillable');
    }
  });
});

describe('finish and decline (BR-04-10, BR-04-12)', () => {
  it('BR-04-10: a decline reason is 5 to 500 characters', () => {
    expect(isValidDeclineReason('  abcd ')).toBe(false);
    expect(isValidDeclineReason('El monto es incorrecto')).toBe(true);
    expect(isValidDeclineReason('x'.repeat(501))).toBe(false);
  });

  it('BR-04-12: Fecha de firma is the Panama date, dd/mm/aaaa', () => {
    expect(formatSigningDate(new Date('2026-12-13T15:00:00Z'))).toBe('13/12/2026');
    // 03:00 UTC is still the previous day in Panama (UTC-05:00).
    expect(formatSigningDate(new Date('2027-01-01T03:00:00Z'))).toBe('31/12/2026');
  });
});
