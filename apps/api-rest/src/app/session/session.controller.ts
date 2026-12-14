import { Body, Controller, HttpCode, Post, Req } from '@nestjs/common';
import {
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiTags,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import { BetterAuthSessions } from '@signatrak/server/auth';
import type { HttpRequestLike } from '../signing/signer-http';
import { ActiveOrganizationDto, SwitchOrganizationDto } from './session.dto';

function userAgentOf(req: HttpRequestLike): string | null {
  const value = req.headers['user-agent'];
  return Array.isArray(value) ? (value[0] ?? null) : (value ?? null);
}

/**
 * FR-01-040, FR-01-041: the member's session. Sign-in, sign-out and the rest
 * live under /v1/auth (Better Auth); this only changes the active organization.
 */
@ApiTags('session')
@Controller('session')
export class SessionController {
  constructor(private readonly sessions: BetterAuthSessions) {}

  /** Makes another of the member's organizations active for this session. */
  @Post('organization')
  @HttpCode(200)
  @ApiOkResponse({ type: ActiveOrganizationDto })
  @ApiUnauthorizedResponse({ description: 'No valid session cookie' })
  @ApiNotFoundResponse({
    description: 'Not a member: looks the same as a missing organization (XR-03)',
  })
  async switchOrganization(
    @Body() body: SwitchOrganizationDto,
    @Req() req: HttpRequestLike,
  ): Promise<ActiveOrganizationDto> {
    const actor = await this.sessions.switchOrganization(req.headers, body.organizationId, {
      ip: req.ip ?? req.socket?.remoteAddress ?? null,
      userAgent: userAgentOf(req),
    });
    return { organizationId: actor.organizationId, role: actor.role };
  }
}
