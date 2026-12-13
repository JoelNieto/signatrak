import { Body, Controller, Get, HttpCode, Param, Post, Req, Res, UseGuards } from '@nestjs/common';
import {
  ApiCreatedResponse,
  ApiGoneResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiSecurity,
  ApiTags,
  ApiUnprocessableEntityResponse,
} from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { ActorGuard, CurrentActor, type Actor } from '@signatrak/server/core';
import { SignerIdentityService } from '@signatrak/server/signing';
import {
  CodeSentDto,
  LinkSummaryDto,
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
  constructor(private readonly identity: SignerIdentityService) {}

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
  @ApiUnprocessableEntityResponse({ description: 'codeTooSoon, codeHourlyLimit, locked' })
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
}

/** FR-04-004: a member opens an envelope addressed to them from the app ("Firmar", FR-03-064). */
@ApiTags('signing')
@ApiSecurity('apiKey')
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
