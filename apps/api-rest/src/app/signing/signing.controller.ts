import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  ParseIntPipe,
  Post,
  Put,
  Redirect,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import {
  ApiConflictResponse,
  ApiCreatedResponse,
  ApiFoundResponse,
  ApiGoneResponse,
  ApiNoContentResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiCookieAuth,
  ApiTags,
  ApiUnauthorizedResponse,
  ApiUnprocessableEntityResponse,
} from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { ActorGuard, CurrentActor, type Actor } from '@signatrak/server/core';
import {
  COPY_PARTS,
  SignerCompletionService,
  SignerCopyService,
  SignerDocumentService,
  SignerIdentityService,
  type CopyPart,
} from '@signatrak/server/signing';
import { SIGNATURE_KINDS, type SignatureKind } from '@signatrak/shared/domain';
import {
  AdoptedSignatureDto,
  AdoptSignatureDto,
  CodeSentDto,
  CompletedCopyDto,
  ConsentedDto,
  DeclinedDto,
  DeclineDto,
  FieldChangeDto,
  FillFieldDto,
  FinishResultDto,
  LinkSummaryDto,
  SignerEnvelopeDto,
  MemberSigningStartDto,
  VerifiedDto,
  VerifyCodeDto,
} from './signing.dto';
import {
  setSessionCookie,
  signerRequest,
  type HttpRequestLike,
  type HttpResponseLike,
} from './signer-http';

const GONE = 'The link no longer works; reason is link.<problem> (FR-04-003)';

/**
 * FRD-04 "API surface": the signer ceremony, token-scoped REST (tech-stack.md).
 * The link token identifies the recipient; after verification an HttpOnly
 * session cookie scoped to `/v1/signing/{token}` authorizes the rest.
 */
@ApiTags('signing')
@Controller('signing/:token')
export class SigningController {
  constructor(
    private readonly identity: SignerIdentityService,
    private readonly documents: SignerDocumentService,
    private readonly completion: SignerCompletionService,
    private readonly copies: SignerCopyService,
  ) {}

  /** FR-04-002, FR-04-003: what the signer may see before verifying, or why the link stopped working. */
  @Get()
  @ApiOkResponse({ type: LinkSummaryDto })
  summary(@Param('token') token: string, @Req() req: HttpRequestLike) {
    return this.identity.summary(signerRequest(req, token));
  }

  /** FR-04-010: send a one-time code to the recipient's email or phone. */
  @Post('code')
  @HttpCode(200)
  @Throttle({ default: { ttl: 60_000, limit: 10 } })
  @ApiOkResponse({ type: CodeSentDto })
  @ApiUnprocessableEntityResponse({
    description: 'codeTooSoon, codeHourlyLimit, smsDailyLimit, locked',
  })
  @ApiGoneResponse({ description: GONE })
  @ApiNotFoundResponse({ description: 'link.invalid' })
  sendCode(@Param('token') token: string, @Req() req: HttpRequestLike): Promise<CodeSentDto> {
    return this.identity.sendCode(signerRequest(req, token));
  }

  /** FR-04-011: check the code and start the session (cookie). */
  @Post('verify')
  @HttpCode(200)
  @Throttle({ default: { ttl: 60_000, limit: 20 } })
  @ApiOkResponse({ type: VerifiedDto })
  @ApiUnprocessableEntityResponse({ description: 'codeInvalid (params.n), codeExpired, locked' })
  @ApiGoneResponse({ description: GONE })
  @ApiNotFoundResponse({ description: 'link.invalid' })
  async verify(
    @Param('token') token: string,
    @Body() body: VerifyCodeDto,
    @Req() req: HttpRequestLike,
    @Res({ passthrough: true }) res: HttpResponseLike,
  ): Promise<VerifiedDto> {
    const { sessionSecret } = await this.identity.verify(signerRequest(req, token), body.code);
    setSessionCookie(res, token, sessionSecret);
    return { verified: true };
  }

  /* Everything below needs the session cookie (BR-04-05): 401 sessionRequired without it. */

  /** FR-04-020: consent to sign electronically, recorded once. */
  @Post('consent')
  @HttpCode(200)
  @ApiOkResponse({ type: ConsentedDto })
  @ApiUnauthorizedResponse({ description: 'sessionRequired' })
  @ApiGoneResponse({ description: GONE })
  consent(@Param('token') token: string, @Req() req: HttpRequestLike): Promise<ConsentedDto> {
    return this.documents.consent(signerRequest(req, token));
  }

  /** FR-04-021..023: message, documents, the signer's own fields and progress. */
  @Get('envelope')
  @ApiOkResponse({ type: SignerEnvelopeDto })
  @ApiUnauthorizedResponse({ description: 'sessionRequired' })
  @ApiGoneResponse({ description: GONE })
  envelope(@Param('token') token: string, @Req() req: HttpRequestLike) {
    return this.documents.envelope(signerRequest(req, token));
  }

  /** FR-04-022: a page image; redirects to a short-lived signed URL (XR-06). */
  @Get('documents/:documentId/pages/:n')
  @Redirect()
  @ApiFoundResponse({ description: 'Location: signed PNG URL' })
  @ApiNotFoundResponse()
  async pageImage(
    @Param('token') token: string,
    @Param('documentId') documentId: string,
    @Param('n', ParseIntPipe) page: number,
    @Req() req: HttpRequestLike,
  ) {
    const url = await this.documents.pageImageUrl(signerRequest(req, token), documentId, page);
    return { url, statusCode: 302 };
  }

  /** FR-04-024: the original PDF, for reading offline. */
  @Get('documents/:documentId/original')
  @Redirect()
  @ApiFoundResponse({ description: 'Location: signed PDF URL' })
  @ApiNotFoundResponse()
  async original(
    @Param('token') token: string,
    @Param('documentId') documentId: string,
    @Req() req: HttpRequestLike,
  ) {
    const url = await this.documents.originalUrl(signerRequest(req, token), documentId);
    return { url, statusCode: 302 };
  }

  /** FR-04-030, FR-04-031: adopt a signature or initials (drawn, typed or uploaded). */
  @Put('signatures/:kind')
  @Throttle({ default: { ttl: 60_000, limit: 20 } })
  @ApiOkResponse({ type: AdoptedSignatureDto })
  @ApiConflictResponse({ description: 'consentRequired' })
  @ApiUnprocessableEntityResponse({
    description:
      'signatureEmpty, signatureTooLarge, signatureInvalidType, invalidSignatureFont, invalidTypedSignature',
  })
  adoptSignature(
    @Param('token') token: string,
    @Param('kind') kind: string,
    @Body() body: AdoptSignatureDto,
    @Req() req: HttpRequestLike,
  ): Promise<AdoptedSignatureDto> {
    if (!SIGNATURE_KINDS.includes(kind as SignatureKind)) throw new BadRequestException();
    return this.documents.adoptSignature(signerRequest(req, token), kind as SignatureKind, {
      method: body.method,
      image: Buffer.from(body.image, 'base64'),
      font: body.font,
      typedText: body.typedText,
      remember: body.remember,
    });
  }

  /** FR-04-033: adopt the one saved in the member's profile or remembered for the email. */
  @Post('signatures/:kind/saved')
  @HttpCode(200)
  @Throttle({ default: { ttl: 60_000, limit: 20 } })
  @ApiOkResponse({ type: AdoptedSignatureDto })
  @ApiNotFoundResponse({ description: 'Nothing saved for this signer' })
  @ApiConflictResponse({ description: 'consentRequired' })
  adoptSavedSignature(
    @Param('token') token: string,
    @Param('kind') kind: string,
    @Req() req: HttpRequestLike,
  ): Promise<AdoptedSignatureDto> {
    if (!SIGNATURE_KINDS.includes(kind as SignatureKind)) throw new BadRequestException();
    return this.documents.adoptSaved(signerRequest(req, token), kind as SignatureKind);
  }

  /** Forget the signature or initials remembered for the signer's email. */
  @Delete('signatures/:kind/saved')
  @HttpCode(204)
  @ApiNoContentResponse()
  @ApiUnauthorizedResponse({ description: 'sessionRequired' })
  async forgetSignature(
    @Param('token') token: string,
    @Param('kind') kind: string,
    @Req() req: HttpRequestLike,
  ): Promise<void> {
    if (!SIGNATURE_KINDS.includes(kind as SignatureKind)) throw new BadRequestException();
    await this.documents.forgetSaved(signerRequest(req, token), kind as SignatureKind);
  }

  /** FR-04-032, FR-04-034: fill or sign one of the signer's own fields. */
  @Put('fields/:fieldId')
  @ApiOkResponse({ type: FieldChangeDto })
  @ApiNotFoundResponse({ description: 'Not one of this signer’s fields (AC-04-13)' })
  @ApiConflictResponse({ description: 'consentRequired' })
  @ApiUnprocessableEntityResponse({
    description:
      'signatureNotAdopted, textTooLong, invalidCheckboxValue, notAnOption, fieldNotFillable',
  })
  fillField(
    @Param('token') token: string,
    @Param('fieldId') fieldId: string,
    @Body() body: FillFieldDto,
    @Req() req: HttpRequestLike,
  ) {
    return this.documents.fillField(signerRequest(req, token), fieldId, body);
  }

  /** FR-04-036: clear a field, until the signer finishes. */
  @Delete('fields/:fieldId')
  @ApiOkResponse({ type: FieldChangeDto })
  @ApiNotFoundResponse()
  clearField(
    @Param('token') token: string,
    @Param('fieldId') fieldId: string,
    @Req() req: HttpRequestLike,
  ) {
    return this.documents.clearField(signerRequest(req, token), fieldId);
  }

  /**
   * FR-04-040, FR-04-041: "Finalizar firma". Idempotent by state: a repeated
   * request from the same session returns the first outcome, so an
   * Idempotency-Key header is accepted but not needed.
   */
  @Post('finish')
  @HttpCode(200)
  @ApiOkResponse({ type: FinishResultDto })
  @ApiConflictResponse({ description: 'consentRequired, documentChanged (BR-04-07)' })
  @ApiUnprocessableEntityResponse({ description: 'fieldsIncomplete (params.next)' })
  @ApiGoneResponse({ description: GONE })
  finish(@Param('token') token: string, @Req() req: HttpRequestLike): Promise<FinishResultDto> {
    return this.completion.finish(signerRequest(req, token));
  }

  /** FR-04-043: decline the envelope with a reason. */
  @Post('decline')
  @HttpCode(200)
  @ApiOkResponse({ type: DeclinedDto })
  @ApiUnprocessableEntityResponse({ description: 'invalidDeclineReason (5 to 500 characters)' })
  @ApiGoneResponse({ description: GONE })
  decline(
    @Param('token') token: string,
    @Body() body: DeclineDto,
    @Req() req: HttpRequestLike,
  ): Promise<DeclinedDto> {
    return this.completion.decline(signerRequest(req, token), body.reason);
  }

  /** FR-04-044: the sealed PDF once complete (FRD-06); redirects to a short-lived URL. */
  @Get('download')
  @Redirect()
  @ApiFoundResponse({ description: 'Location: signed URL of the sealed PDF' })
  @ApiConflictResponse({ description: 'notSealed' })
  @ApiGoneResponse({ description: GONE })
  async download(@Param('token') token: string, @Req() req: HttpRequestLike) {
    return { url: await this.completion.downloadUrl(signerRequest(req, token)), statusCode: 302 };
  }

  /**
   * FR-07-031: the completed copy, opened from the completed email without a
   * code for 30 days after sealing. No session: the link is the credential.
   */
  @Get('completed-copy')
  @ApiOkResponse({ type: CompletedCopyDto })
  @ApiGoneResponse({ description: GONE })
  @ApiNotFoundResponse({ description: 'link.invalid' })
  completedCopy(@Param('token') token: string, @Req() req: HttpRequestLike) {
    return this.copies.copy(signerRequest(req, token));
  }

  /** FR-07-031, FR-06-050: the sealed PDF or the certificate; writes `document.downloaded`. */
  @Get('completed-copy/:part')
  @Redirect()
  @Throttle({ default: { ttl: 60_000, limit: 30 } })
  @ApiFoundResponse({ description: 'Location: short-lived signed URL of the part' })
  @ApiConflictResponse({ description: 'notSealed, copyLinkClosed (past 30 days)' })
  @ApiGoneResponse({ description: GONE })
  async completedCopyPart(
    @Param('token') token: string,
    @Param('part') part: string,
    @Req() req: HttpRequestLike,
  ) {
    if (!COPY_PARTS.includes(part as CopyPart)) throw new BadRequestException();
    const url = await this.copies.downloadUrl(signerRequest(req, token), part as CopyPart);
    return { url, statusCode: 302 };
  }
}

/** FR-04-004: a member opens an envelope addressed to them from the app ("Firmar", FR-03-064). */
@ApiTags('signing')
@ApiCookieAuth('session')
@UseGuards(ActorGuard)
@Controller('envelopes/:id/signing-session')
export class MemberSigningController {
  constructor(private readonly identity: SignerIdentityService) {}

  @Post()
  @HttpCode(201)
  @ApiCreatedResponse({ type: MemberSigningStartDto })
  @ApiNotFoundResponse({ description: 'Not a signer of this envelope (XR-03)' })
  @ApiGoneResponse({ description: GONE })
  async start(
    @CurrentActor() actor: Actor,
    @Param('id') envelopeId: string,
    @Req() req: HttpRequestLike,
    @Res({ passthrough: true }) res: HttpResponseLike,
  ): Promise<MemberSigningStartDto> {
    const evidence = signerRequest(req, '');
    const start = await this.identity.startAsMember(actor, envelopeId, evidence);
    if (start.sessionSecret) setSessionCookie(res, start.token, start.sessionSecret);
    return { token: start.token, verified: start.sessionSecret !== null };
  }
}
