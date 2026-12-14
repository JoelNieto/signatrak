import { Body, Controller, Delete, HttpCode, Post, Req, UseGuards } from '@nestjs/common';
import {
  ApiOkResponse,
  ApiTags,
  ApiUnauthorizedResponse,
  ApiUnprocessableEntityResponse,
} from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { OrganizationService } from '@signatrak/server/auth';
import { ActorGuard, CurrentActor, type Actor } from '@signatrak/server/core';
import type { HttpRequestLike } from '../signing/signer-http';
import { LogoDto, UploadLogoDto } from './organization.dto';

function requestInfo(req: HttpRequestLike) {
  const ua = req.headers['user-agent'];
  return {
    ip: req.ip ?? req.socket?.remoteAddress ?? null,
    userAgent: (Array.isArray(ua) ? ua[0] : ua) ?? null,
  };
}

/** FR-02-030: the organization's logo. Owner and Admins only (BR-02-02). */
@ApiTags('organization')
@Controller('organization')
@UseGuards(ActorGuard)
export class OrganizationController {
  constructor(private readonly organizations: OrganizationService) {}

  @Post('logo')
  @HttpCode(200)
  @Throttle({ default: { ttl: 60_000, limit: 10 } })
  @ApiOkResponse({ type: LogoDto })
  @ApiUnauthorizedResponse({ description: 'No valid session' })
  @ApiUnprocessableEntityResponse({
    description: 'logoType, logoTooSmall, logoTooLarge, notAllowed',
  })
  async upload(
    @CurrentActor() actor: Actor,
    @Body() body: UploadLogoDto,
    @Req() req: HttpRequestLike,
  ): Promise<LogoDto> {
    const bytes = Buffer.from(body.image, 'base64');
    const org = await this.organizations.setLogo(actor, bytes, requestInfo(req));
    return { logoUrl: org.logoUrl };
  }

  @Delete('logo')
  @ApiOkResponse({ type: LogoDto })
  @ApiUnprocessableEntityResponse({ description: 'notAllowed' })
  async remove(@CurrentActor() actor: Actor, @Req() req: HttpRequestLike): Promise<LogoDto> {
    const org = await this.organizations.removeLogo(actor, requestInfo(req));
    return { logoUrl: org.logoUrl };
  }
}
