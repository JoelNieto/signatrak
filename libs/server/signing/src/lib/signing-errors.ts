import { HttpException, HttpStatus, UnauthorizedException } from '@nestjs/common';
import type { SigningLinkProblem } from '@signatrak/shared/domain';

/**
 * The link no longer works (FR-04-003, BR-04-05, BR-04-13). Unknown tokens are
 * 404; links that did work once are 410 Gone. `reason` is `link.<problem>`, so
 * the signer page shows the matching `sign.link.*` message.
 */
export class SigningLinkUnavailable extends HttpException {
  readonly reason: string;

  constructor(
    readonly problem: SigningLinkProblem,
    readonly params: Record<string, unknown> = {},
  ) {
    const status = problem === 'invalid' ? HttpStatus.NOT_FOUND : HttpStatus.GONE;
    const reason = `link.${problem}`;
    super({ statusCode: status, message: reason, reason, params }, status);
    this.reason = reason;
  }
}

/** No verified session, or it ended (FR-04-011): the signer must verify again. */
export class SignerSessionRequired extends UnauthorizedException {
  readonly reason = 'sessionRequired';
  readonly params = {};

  constructor() {
    super({ statusCode: 401, message: 'sessionRequired', reason: 'sessionRequired', params: {} });
  }
}
