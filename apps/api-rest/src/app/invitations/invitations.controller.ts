import { Body, Controller, Get, HttpCode, Param, Post, Req, Res } from '@nestjs/common';
import {
  ApiConflictResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiTags,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { InvitationAcceptance } from '@signatrak/server/auth';
import type { HttpRequestLike, HttpResponseLike } from '../signing/signer-http';
import {
  AcceptedInvitationDto,
  AcceptInvitationDto,
  InvitationPreviewDto,
} from './invitations.dto';

function requestInfo(req: HttpRequestLike) {
  const ua = req.headers['user-agent'];
  return {
    ip: req.ip ?? req.socket?.remoteAddress ?? null,
    userAgent: (Array.isArray(ua) ? ua[0] : ua) ?? null,
  };
}

/**
 * FR-02-002, FR-02-003, FR-02-006: the public invitation link. Outside the
 * member session guard: someone without an account opens it too.
 */
@ApiTags('invitations')
@Controller('invitations')
export class InvitationsController {
  constructor(private readonly invitations: InvitationAcceptance) {}

  @Get(':token')
  @Throttle({ default: { ttl: 60_000, limit: 20 } })
  @ApiOkResponse({ type: InvitationPreviewDto })
  @ApiNotFoundResponse({ description: 'Expired, used, revoked or replaced (org.invite.expired)' })
  preview(@Param('token') token: string): Promise<InvitationPreviewDto> {
    return this.invitations.preview(token);
  }

  @Post(':token/accept')
  @HttpCode(200)
  @Throttle({ default: { ttl: 60_000, limit: 10 } })
  @ApiOkResponse({ type: AcceptedInvitationDto })
  @ApiNotFoundResponse({ description: 'Expired, used, revoked or replaced (org.invite.expired)' })
  @ApiUnauthorizedResponse({ description: 'No session and no name and password given' })
  @ApiConflictResponse({
    description: 'reason wrongAccount (signed in as another address) or accountExists',
  })
  async accept(
    @Param('token') token: string,
    @Body() body: AcceptInvitationDto,
    @Req() req: HttpRequestLike,
    @Res({ passthrough: true }) res: HttpResponseLike,
  ): Promise<AcceptedInvitationDto> {
    const accepted =
      body.password !== undefined && body.name !== undefined
        ? await this.invitations.acceptWithNewAccount(
            token,
            { name: body.name, password: body.password },
            req.headers,
            requestInfo(req),
          )
        : await this.invitations.acceptSignedIn(token, req.headers, requestInfo(req));
    if (accepted.setCookies.length > 0) res.setHeader('set-cookie', accepted.setCookies);
    return { organizationId: accepted.organizationId };
  }
}
