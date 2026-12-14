import { Body, Controller, Get, HttpCode, NotFoundException, Param, Post } from '@nestjs/common';
import {
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiTags,
  ApiTooManyRequestsResponse,
} from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { VerificationService, type VerificationResult } from '@signatrak/server/sealing';
import { VerificationResultDto, VerifyHashDto } from './verify.dto';

/** BR-06-05: 20 lookups per minute per IP on each lookup route. */
const LOOKUP_LIMIT = { default: { ttl: 60_000, limit: 20 } };
const NO_MATCH = 'No match. A wrong code and a missing envelope look the same (BR-06-05)';

function found(result: VerificationResult | null): VerificationResult {
  if (!result) throw new NotFoundException();
  return result;
}

/** FR-06-052..055: the public verification page's lookups. No account, no cookies. */
@ApiTags('verify')
@Controller('verify')
export class VerifyController {
  constructor(private readonly verification: VerificationService) {}

  /** The QR target and the code form (FR-06-055). */
  @Get(':code')
  @Throttle(LOOKUP_LIMIT)
  @ApiOkResponse({ type: VerificationResultDto })
  @ApiNotFoundResponse({ description: NO_MATCH })
  @ApiTooManyRequestsResponse({ description: 'BR-06-05' })
  async byCode(@Param('code') code: string) {
    return found(await this.verification.byCode(code));
  }

  /** A PDF the visitor picked, hashed in the browser; the file never leaves it (FR-06-052). */
  @Post('hash')
  @HttpCode(200)
  @Throttle(LOOKUP_LIMIT)
  @ApiOkResponse({ type: VerificationResultDto })
  @ApiNotFoundResponse({ description: NO_MATCH })
  @ApiTooManyRequestsResponse({ description: 'BR-06-05' })
  async byHash(@Body() body: VerifyHashDto) {
    return found(await this.verification.byHash(body.sha256));
  }
}
